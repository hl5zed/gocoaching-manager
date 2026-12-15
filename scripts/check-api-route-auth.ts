/**
 * API 라우트 권한 확인 점검
 *
 * src/app/api/**\/route.ts 의 모든 HTTP 핸들러가 권한 확인을 거치는지 검사한다.
 * 인정하는 근거:
 *   1. 핸들러 안에서 src/lib/auth 의 확인 함수를 직접 호출
 *   2. 같은 파일의 보조 함수를 거쳐 호출
 *   3. src/ 의 다른 함수(@/lib/api/... 등)를 거쳐 호출 (최대 MAX_DEPTH 단계)
 *   4. proxy 의 역할 확인(getAllowedRolesForPath)이 걸린 경로
 *   5. 공개 허용 목록(PUBLIC_API_ALLOWLIST)
 * 근거를 찾지 못한 핸들러가 있으면 exit 1 로 끝난다.
 *
 * 실행: node --experimental-strip-types scripts/check-api-route-auth.ts [--verbose]
 */
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";

type RouteAccessModule = typeof import("../src/lib/auth/route-access");

const { getAllowedRolesForPath } = (await import(
  "../src/lib/auth/route-access.ts" as string
)) as RouteAccessModule;

const API_ROOT = path.join("src", "app", "api");
const SRC_ROOT = "src";
const AUTH_LIB_DIR = path.join("src", "lib", "auth");
const MAX_DEPTH = 4;
const verbose = process.argv.includes("--verbose");

const HTTP_METHODS = new Set([
  "GET",
  "POST",
  "PATCH",
  "PUT",
  "DELETE",
  "HEAD",
  "OPTIONS",
]);

/** src/lib/auth 에서 가져와 호출하면 권한(신원·역할) 확인으로 인정하는 함수 */
const AUTH_GUARD_FUNCTIONS = new Set([
  "getSession",
  "requireAuth",
  "requireAdminProfile",
  "requireSuperAdmin",
  "getVerifiedProfileId",
  "getVerifiedProfileLocale",
  "getVerifiedProfileLocaleResolution",
  "getVerifiedRolesFromHeaders",
  "getRolesWithHeaderFallback",
  "getUserRoles",
  "ensureCoachLevelAccess",
  "getCoachRoleRowsWithHeaderFallback",
  "resolveAdminProfileScope",
]);

type AllowlistEntry = {
  path: string;
  match: "exact" | "prefix";
  reason: string;
};

/** 로그인 없이(또는 로그인만으로) 열려 있어도 되는 경로 */
const PUBLIC_API_ALLOWLIST: AllowlistEntry[] = [
  {
    path: "/api/csp-report",
    match: "exact",
    reason: "브라우저가 로그인 없이 보내는 CSP 위반 보고",
  },
  {
    path: "/api/invitations/accept",
    match: "exact",
    reason: "초대 수락 (로그인 직후 진입)",
  },
  {
    path: "/api/i18n/",
    match: "prefix",
    reason: "번역 문구 조회 (proxy에서 로그인만 확인)",
  },
];

const JS_KEYWORDS = new Set([
  "if",
  "for",
  "while",
  "switch",
  "catch",
  "function",
  "return",
  "typeof",
  "await",
  "new",
  "super",
  "import",
]);

type ImportBinding = {
  importedName: string;
  resolvedFile: string | null;
};

type SourceFile = {
  raw: string;
  masked: string;
  imports: Map<string, ImportBinding>;
};

type Definition =
  | { kind: "body"; body: string }
  | { kind: "alias"; target: string };

type SearchNode = {
  file: string;
  name: string;
  chain: string[];
  leftStartFile: boolean;
};

type GuardEvidence = {
  kind: "direct" | "same-file" | "lib";
  chain: string[];
};

type HandlerResult = {
  method: string;
  urlPath: string;
  file: string;
  status: "ok" | "allowlisted" | "fail";
  evidence: string;
};

const sourceCache = new Map<string, SourceFile | null>();

function toDisplayPath(filePath: string) {
  return filePath.split(path.sep).join("/");
}

function walkRouteFiles(directoryPath: string, results: string[]) {
  if (!existsSync(directoryPath)) {
    return;
  }

  for (const entry of readdirSync(directoryPath)) {
    const entryPath = path.join(directoryPath, entry);

    if (statSync(entryPath).isDirectory()) {
      walkRouteFiles(entryPath, results);
      continue;
    }

    if (entry === "route.ts" || entry === "route.tsx") {
      results.push(entryPath);
    }
  }
}

/**
 * 주석과 문자열 내용을 공백으로 바꾼다(줄바꿈과 위치는 유지).
 * 템플릿 문자열의 ${ } 안 코드는 그대로 둔다.
 */
function maskSource(source: string) {
  const out = source.split("");
  const length = source.length;

  const blank = (index: number) => {
    if (out[index] !== "\n" && out[index] !== "\r") {
      out[index] = " ";
    }
  };

  function scanTemplate(start: number): number {
    let index = start;

    while (index < length) {
      const char = source[index];

      if (char === "\\") {
        blank(index);
        blank(index + 1);
        index += 2;
        continue;
      }

      if (char === "`") {
        return index + 1;
      }

      if (char === "$" && source[index + 1] === "{") {
        index = scanCode(index + 2, true);
        continue;
      }

      blank(index);
      index += 1;
    }

    return index;
  }

  function scanCode(start: number, stopAtClosingBrace: boolean): number {
    let index = start;
    let depth = 0;

    while (index < length) {
      const char = source[index];
      const next = source[index + 1];

      if (char === "/" && next === "/") {
        while (index < length && source[index] !== "\n") {
          blank(index);
          index += 1;
        }
        continue;
      }

      if (char === "/" && next === "*") {
        while (index < length && !(source[index] === "*" && source[index + 1] === "/")) {
          blank(index);
          index += 1;
        }
        blank(index);
        blank(index + 1);
        index += 2;
        continue;
      }

      if (char === "'" || char === '"') {
        index += 1;
        while (index < length && source[index] !== char && source[index] !== "\n") {
          if (source[index] === "\\") {
            blank(index);
            index += 1;
          }
          blank(index);
          index += 1;
        }
        index += 1;
        continue;
      }

      if (char === "`") {
        index = scanTemplate(index + 1);
        continue;
      }

      if (char === "{") {
        depth += 1;
      } else if (char === "}") {
        if (stopAtClosingBrace && depth === 0) {
          return index + 1;
        }
        depth -= 1;
      }

      index += 1;
    }

    return index;
  }

  scanCode(0, false);
  return out.join("");
}

function findMatchingBracket(masked: string, openIndex: number) {
  const open = masked[openIndex];
  const close = open === "(" ? ")" : open === "{" ? "}" : "]";
  let depth = 0;

  for (let index = openIndex; index < masked.length; index += 1) {
    if (masked[index] === open) {
      depth += 1;
    } else if (masked[index] === close) {
      depth -= 1;

      if (depth === 0) {
        return index;
      }
    }
  }

  return -1;
}

function resolveModule(fromFile: string, specifier: string) {
  let basePath: string;

  if (specifier.startsWith("@/")) {
    basePath = path.join(SRC_ROOT, specifier.slice(2));
  } else if (specifier.startsWith(".")) {
    basePath = path.join(path.dirname(fromFile), specifier);
  } else {
    return null;
  }

  const candidates = [
    basePath,
    `${basePath}.ts`,
    `${basePath}.tsx`,
    path.join(basePath, "index.ts"),
    path.join(basePath, "index.tsx"),
  ];

  for (const candidate of candidates) {
    if (existsSync(candidate) && statSync(candidate).isFile()) {
      return path.normalize(candidate);
    }
  }

  return null;
}

function parseImports(filePath: string, raw: string) {
  const imports = new Map<string, ImportBinding>();
  const importPattern =
    /^\s*import\s+(type\s+)?([\s\S]*?)\s+from\s+["']([^"']+)["']/gm;

  for (const match of raw.matchAll(importPattern)) {
    if (match[1]) {
      continue;
    }

    const clause = match[2].trim();
    const resolvedFile = resolveModule(filePath, match[3]);
    const braceStart = clause.indexOf("{");

    const defaultPart = (braceStart === -1 ? clause : clause.slice(0, braceStart))
      .replace(/,\s*$/, "")
      .trim();

    if (defaultPart && !defaultPart.startsWith("*")) {
      imports.set(defaultPart, { importedName: "default", resolvedFile });
    }

    if (braceStart === -1) {
      continue;
    }

    const namedPart = clause.slice(braceStart + 1, clause.lastIndexOf("}"));

    for (const item of namedPart.split(",")) {
      const trimmed = item.trim();

      if (!trimmed || trimmed.startsWith("type ")) {
        continue;
      }

      const [importedName, localName] = trimmed.split(/\s+as\s+/);
      imports.set((localName ?? importedName).trim(), {
        importedName: importedName.trim(),
        resolvedFile,
      });
    }
  }

  return imports;
}

function loadSource(filePath: string) {
  if (sourceCache.has(filePath)) {
    return sourceCache.get(filePath) ?? null;
  }

  if (!existsSync(filePath)) {
    sourceCache.set(filePath, null);
    return null;
  }

  const raw = readFileSync(filePath, "utf8");
  const source: SourceFile = {
    raw,
    masked: maskSource(raw),
    imports: parseImports(filePath, raw),
  };

  sourceCache.set(filePath, source);
  return source;
}

function escapeRegExp(value: string) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** ) 다음부터 함수 본문을 찾는다. 반환 타입 표기와 오버로드 선언은 건너뛴다. */
function extractBodyAfterParams(masked: string, closeParenIndex: number) {
  let angleDepth = 0;
  let index = closeParenIndex + 1;
  let previousNonSpace = ")";

  while (index < masked.length) {
    const char = masked[index];

    if (char === "=" && masked[index + 1] === ">") {
      if (angleDepth === 0) {
        let bodyStart = index + 2;

        while (/\s/.test(masked[bodyStart] ?? "")) {
          bodyStart += 1;
        }

        if (masked[bodyStart] === "{") {
          const bodyEnd = findMatchingBracket(masked, bodyStart);
          return bodyEnd === -1 ? null : masked.slice(bodyStart, bodyEnd + 1);
        }

        const statementEnd = masked.indexOf(";", bodyStart);
        return masked.slice(bodyStart, statementEnd === -1 ? undefined : statementEnd);
      }

      index += 2;
      previousNonSpace = ">";
      continue;
    }

    if (char === "<") {
      angleDepth += 1;
    } else if (char === ">") {
      angleDepth -= 1;
    } else if (char === ";" && angleDepth === 0) {
      return null;
    } else if (char === "{" && angleDepth === 0) {
      const blockEnd = findMatchingBracket(masked, index);

      if (blockEnd === -1) {
        return null;
      }

      if (previousNonSpace === ":" || previousNonSpace === "|" || previousNonSpace === "&") {
        index = blockEnd + 1;
        previousNonSpace = "}";
        continue;
      }

      return masked.slice(index, blockEnd + 1);
    }

    if (!/\s/.test(char)) {
      previousNonSpace = char;
    }

    index += 1;
  }

  return null;
}

function findDefinition(source: SourceFile, name: string): Definition | null {
  const { masked } = source;
  const escapedName = escapeRegExp(name);

  const functionPattern = new RegExp(
    `(?<![\\w$])function\\s*\\*?\\s+${escapedName}\\s*(?:<[^>]*>)?\\s*\\(`,
    "g",
  );

  for (const match of masked.matchAll(functionPattern)) {
    const openParenIndex = (match.index ?? 0) + match[0].length - 1;
    const closeParenIndex = findMatchingBracket(masked, openParenIndex);

    if (closeParenIndex === -1) {
      continue;
    }

    const body = extractBodyAfterParams(masked, closeParenIndex);

    if (body) {
      return { kind: "body", body };
    }
  }

  const variablePattern = new RegExp(
    `(?<![\\w$])(?:const|let|var)\\s+${escapedName}\\s*(?::[^=;]*)?=(?!=)\\s*`,
    "g",
  );

  for (const match of masked.matchAll(variablePattern)) {
    const initializerStart = (match.index ?? 0) + match[0].length;
    const rest = masked.slice(initializerStart);

    const aliasMatch = /^([A-Za-z_$][\w$]*)\s*;/.exec(rest);

    if (aliasMatch) {
      return { kind: "alias", target: aliasMatch[1] };
    }

    const functionStart = /^(?:async\s+)?(?:function\b[^(]*)?\(/.exec(rest);

    if (functionStart) {
      const openParenIndex = initializerStart + functionStart[0].length - 1;
      const closeParenIndex = findMatchingBracket(masked, openParenIndex);

      if (closeParenIndex !== -1) {
        const body = extractBodyAfterParams(masked, closeParenIndex);

        if (body) {
          return { kind: "body", body };
        }
      }
    }

    // 감싼 함수(withX(...))나 단일 인자 화살표 함수 등: 문장 끝까지를 본문으로 본다.
    let depth = 0;

    for (let index = initializerStart; index < masked.length; index += 1) {
      const char = masked[index];

      if (char === "(" || char === "{" || char === "[") {
        depth += 1;
      } else if (char === ")" || char === "}" || char === "]") {
        depth -= 1;
      } else if (char === ";" && depth === 0) {
        return { kind: "body", body: masked.slice(initializerStart, index) };
      }
    }
  }

  return null;
}

function isAuthLibFile(filePath: string) {
  return path.normalize(filePath).startsWith(AUTH_LIB_DIR + path.sep);
}

function isInsideSrc(filePath: string) {
  return path.normalize(filePath).startsWith(SRC_ROOT + path.sep);
}

function collectCalledNames(body: string) {
  const names = new Set<string>();
  const callPattern = /(?<![\w$.])([A-Za-z_$][\w$]*)\s*(?:<[^()]*?>)?\s*\(/g;

  for (const match of body.matchAll(callPattern)) {
    if (!JS_KEYWORDS.has(match[1])) {
      names.add(match[1]);
    }
  }

  return names;
}

function findGuardEvidence(startFile: string, startName: string) {
  const queue: SearchNode[] = [
    { file: startFile, name: startName, chain: [], leftStartFile: false },
  ];
  const visited = new Set<string>();
  let unresolvedStart = false;

  while (queue.length > 0) {
    const node = queue.shift();

    if (!node) {
      break;
    }

    const visitKey = `${node.file}#${node.name}`;

    if (visited.has(visitKey) || node.chain.length > MAX_DEPTH) {
      continue;
    }

    visited.add(visitKey);

    const source = loadSource(node.file);
    const definition = source ? findDefinition(source, node.name) : null;

    if (!source || !definition) {
      if (node.chain.length === 0) {
        unresolvedStart = true;
      }
      continue;
    }

    const evidenceKind = (chain: string[]): GuardEvidence["kind"] => {
      if (chain.length === 0) {
        return "direct";
      }

      return node.leftStartFile ? "lib" : "same-file";
    };

    const nextChain = (label: string) => [...node.chain, label];
    const fileLabel = node.file === startFile ? "" : ` (${toDisplayPath(node.file)})`;

    if (definition.kind === "alias") {
      queue.push({ ...node, name: definition.target });
      continue;
    }

    if (/\.auth\s*\.\s*(?:getUser|getClaims)\s*\(/.test(definition.body)) {
      return {
        evidence: {
          kind: evidenceKind(node.chain),
          chain: nextChain("supabase.auth.getUser"),
        },
        unresolvedStart,
      };
    }

    for (const calledName of collectCalledNames(definition.body)) {
      const binding = source.imports.get(calledName);

      if (binding) {
        if (!binding.resolvedFile || !isInsideSrc(binding.resolvedFile)) {
          continue;
        }

        if (
          isAuthLibFile(binding.resolvedFile) &&
          AUTH_GUARD_FUNCTIONS.has(binding.importedName)
        ) {
          return {
            evidence: {
              kind: evidenceKind(node.chain),
              chain: nextChain(binding.importedName),
            },
            unresolvedStart,
          };
        }

        queue.push({
          file: binding.resolvedFile,
          name: binding.importedName,
          chain: nextChain(`${binding.importedName} (${toDisplayPath(binding.resolvedFile)})`),
          leftStartFile: node.leftStartFile || binding.resolvedFile !== startFile,
        });
        continue;
      }

      if (calledName !== node.name && findDefinition(source, calledName)) {
        queue.push({
          file: node.file,
          name: calledName,
          chain: nextChain(`${calledName}${fileLabel}`),
          leftStartFile: node.leftStartFile,
        });
      }
    }
  }

  return { evidence: null, unresolvedStart };
}

function toUrlPath(routeFile: string) {
  const relative = path.relative(path.join("src", "app"), path.dirname(routeFile));
  const segments = relative
    .split(path.sep)
    .filter((segment) => !(segment.startsWith("(") && segment.endsWith(")")));

  return `/${segments.join("/")}`;
}

function findAllowlistEntry(urlPath: string) {
  return (
    PUBLIC_API_ALLOWLIST.find((entry) =>
      entry.match === "exact" ? urlPath === entry.path : urlPath.startsWith(entry.path),
    ) ?? null
  );
}

type HandlerEntry = {
  method: string;
  file: string;
  name: string;
};

function findHandlers(routeFile: string, source: SourceFile) {
  const handlers: HandlerEntry[] = [];
  const seen = new Set<string>();

  const add = (method: string, file: string, name: string) => {
    if (HTTP_METHODS.has(method) && !seen.has(method)) {
      seen.add(method);
      handlers.push({ method, file, name });
    }
  };

  for (const match of source.masked.matchAll(
    /export\s+(?:async\s+)?function\s*\*?\s*([A-Z]+)\s*[(<]/g,
  )) {
    add(match[1], routeFile, match[1]);
  }

  for (const match of source.masked.matchAll(/export\s+(?:const|let|var)\s+([A-Z]+)\b/g)) {
    add(match[1], routeFile, match[1]);
  }

  for (const match of source.raw.matchAll(
    /export\s*\{([^}]*)\}\s*(?:from\s*["']([^"']+)["'])?/g,
  )) {
    const targetFile = match[2] ? resolveModule(routeFile, match[2]) : routeFile;

    for (const item of match[1].split(",")) {
      const trimmed = item.trim();

      if (!trimmed) {
        continue;
      }

      const [localName, exportedName] = trimmed.split(/\s+as\s+/);
      const method = (exportedName ?? localName).trim();

      add(method, targetFile ?? `${routeFile}::${match[2] ?? ""}`, localName.trim());
    }
  }

  return handlers;
}

function describeEvidence(evidence: GuardEvidence) {
  const kindLabel =
    evidence.kind === "direct"
      ? "직접"
      : evidence.kind === "same-file"
        ? "같은 파일 함수"
        : "lib 함수";

  return `${kindLabel}: ${evidence.chain.join(" → ")}`;
}

function checkRoutes() {
  const routeFiles: string[] = [];
  walkRouteFiles(API_ROOT, routeFiles);
  routeFiles.sort();

  const results: HandlerResult[] = [];
  const filesWithoutHandlers: string[] = [];

  for (const routeFile of routeFiles) {
    const source = loadSource(routeFile);

    if (!source) {
      continue;
    }

    const urlPath = toUrlPath(routeFile);
    const handlers = findHandlers(routeFile, source);

    if (handlers.length === 0) {
      filesWithoutHandlers.push(routeFile);
      continue;
    }

    for (const handler of handlers) {
      const { evidence, unresolvedStart } = findGuardEvidence(handler.file, handler.name);
      const proxyRoles = getAllowedRolesForPath(urlPath);
      const allowlistEntry = findAllowlistEntry(urlPath);
      const notes: string[] = [];

      if (evidence) {
        notes.push(describeEvidence(evidence));
      }

      if (proxyRoles) {
        notes.push(`proxy 역할 확인: ${proxyRoles.join(", ")}`);
      }

      let status: HandlerResult["status"];

      if (evidence || proxyRoles) {
        status = "ok";
      } else if (allowlistEntry) {
        status = "allowlisted";
        notes.push(`공개 허용 목록: ${allowlistEntry.reason}`);
      } else {
        status = "fail";
        notes.push(
          unresolvedStart
            ? "핸들러 정의를 분석하지 못함 (직접 확인 필요)"
            : "권한 확인 근거 없음",
        );
      }

      results.push({
        method: handler.method,
        urlPath,
        file: routeFile,
        status,
        evidence: notes.join(" / "),
      });
    }
  }

  return { routeFiles, results, filesWithoutHandlers };
}

function main() {
  const { routeFiles, results, filesWithoutHandlers } = checkRoutes();

  if (routeFiles.length === 0) {
    console.error(`[check-api-route-auth] ${toDisplayPath(API_ROOT)} 에서 route 파일을 찾지 못했습니다.`);
    process.exitCode = 1;
    return;
  }

  const statusLabel: Record<HandlerResult["status"], string> = {
    ok: "OK  ",
    allowlisted: "허용",
    fail: "실패",
  };

  for (const result of results) {
    if (verbose || result.status === "fail") {
      const line = `${statusLabel[result.status]} ${result.method.padEnd(6)} ${result.urlPath.padEnd(52)} ${result.evidence}`;

      if (result.status === "fail") {
        console.error(`${line}\n      파일: ${toDisplayPath(result.file)}`);
      } else {
        console.log(line);
      }
    }
  }

  for (const filePath of filesWithoutHandlers) {
    console.warn(`경고: HTTP 핸들러를 찾지 못한 route 파일 - ${toDisplayPath(filePath)}`);
  }

  const urlPaths = new Set(results.map((result) => result.urlPath));

  for (const entry of PUBLIC_API_ALLOWLIST) {
    const used = [...urlPaths].some((urlPath) =>
      entry.match === "exact" ? urlPath === entry.path : urlPath.startsWith(entry.path),
    );

    if (!used) {
      console.warn(`경고: 공개 허용 목록의 ${entry.path} 에 해당하는 라우트가 없습니다.`);
    }
  }

  const failed = results.filter((result) => result.status === "fail");
  const allowlisted = results.filter((result) => result.status === "allowlisted");

  console.log(
    `[check-api-route-auth] route 파일 ${routeFiles.length}개, 핸들러 ${results.length}개 검사: ` +
      `권한 확인 ${results.length - failed.length - allowlisted.length}개, ` +
      `공개 허용 ${allowlisted.length}개, 실패 ${failed.length}개`,
  );

  if (failed.length > 0 || filesWithoutHandlers.length > 0) {
    console.error(
      "[check-api-route-auth] 권한 확인 근거가 없는 API 핸들러가 있습니다. " +
        "핸들러에서 src/lib/auth 의 확인 함수를 호출하거나, 공개 경로라면 PUBLIC_API_ALLOWLIST 에 이유와 함께 추가하세요.",
    );
    process.exitCode = 1;
  }
}

main();
