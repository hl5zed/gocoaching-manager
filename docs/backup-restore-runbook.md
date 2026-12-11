# Supabase 백업·복구 실행 안내서

**백업 생성:** `.github/workflows/supabase-backup.yml` (매일 태국 시간 03:00, 수동 실행 가능)  
**보관:** GitHub Actions Artifacts, 90일, AES256 암호화 (`.tar.gz.gpg`)  
**원칙:** 운영 DB에 바로 덮어쓰지 않는다. **항상 staging(또는 새 프로젝트)에 먼저 복원 → 검증 → 운영 반영.**  
**금지:** `supabase db reset`, 운영 DB에 `schema.sql` 재실행, 확인 없이 `DROP`/`TRUNCATE`

---

## 0. 최초 1회 설정

### 0-1. Repository secrets 등록

GitHub 저장소 → Settings → Secrets and variables → Actions → New repository secret

| 이름 | 값 |
|------|----|
| `SUPABASE_DB_URL` | Supabase Dashboard → **Connect** → **Session pooler** 연결 문자열 (포트 **5432**, 비밀번호 포함) |
| `BACKUP_PASSPHRASE` | 충분히 긴 임의 비밀번호 (20자 이상 권장) |

> `BACKUP_PASSPHRASE`를 잃어버리면 **모든 백업을 열 수 없습니다.** 비밀번호 관리자 등 GitHub 밖에도 반드시 보관하세요.  
> Direct connection(포트 5432, `db.<ref>.supabase.co`)은 IPv6 전용이라 GitHub에서 접속되지 않습니다. 반드시 **Session pooler** 주소를 쓰세요.

또는 `gh` CLI (값은 실행 후 직접 입력):

```powershell
gh secret set SUPABASE_DB_URL
```

```powershell
gh secret set BACKUP_PASSPHRASE
```

### 0-2. 첫 실행 확인

1. GitHub → Actions → **Supabase Daily Backup** → **Run workflow**
2. 성공(초록) 확인 → 실행 화면 하단 **Artifacts**에 `supabase-backup-YYYYMMDD-HHMM` 생성 확인
3. 아래 1~2절대로 한 번 내려받아 **복호화·압축 해제까지** 해 보고, `manifest.txt` 행 수가 실제와 비슷한지 확인

### 0-3. 로컬 도구 (복원할 때만 필요)

| 도구 | 확인 명령 | 비고 |
|------|-----------|------|
| gpg | `gpg --version` | Git for Windows에 포함 (`C:\Program Files\Git\usr\bin\gpg.exe`) |
| tar | `tar --version` | Windows 10 이상 기본 포함 |
| psql | `psql --version` | PostgreSQL **17** 클라이언트 설치 (Supabase 서버 버전 이상) |
| gh | `gh --version` | 선택. 웹에서 Artifact를 직접 내려받아도 됨 |

---

## 1. 백업 내려받기

웹: Actions → 원하는 날짜의 실행 → Artifacts → 다운로드 (zip 안에 `.tar.gz.gpg` 1개)

또는 CLI:

```powershell
gh run list --workflow supabase-backup.yml --limit 10
```

```powershell
gh run download <RUN_ID> --dir C:\restore
```

---

## 2. 복호화·압축 해제

```powershell
cd C:\restore\supabase-backup-YYYYMMDD-HHMM
```

```powershell
gpg --decrypt --output backup.tar.gz supabase-backup-YYYYMMDD-HHMM.tar.gz.gpg
```

(비밀번호 입력 창에 `BACKUP_PASSPHRASE` 입력)

```powershell
tar -xzf backup.tar.gz
```

결과 파일:

| 파일 | 내용 |
|------|------|
| `roles.sql` | 사용자 정의 DB 역할 |
| `schema.sql` | 테이블·함수·RLS 정책 등 구조 |
| `data.sql` | 전체 데이터 (COPY 형식) |
| `auth_data.sql` | (있을 때만) `data.sql`에 auth.users가 빠졌을 때 따로 뜬 auth 데이터 |
| `manifest.txt` | 백업 시각, 테이블별 행 수 |

> 복원 작업이 끝나면 `backup.tar.gz`와 압축 해제한 `.sql` 파일은 **삭제**하세요 (개인정보 포함).

---

## 3. 상황별 복구 방법

| 상황 | 방법 |
|------|------|
| 특정 기록 몇 건을 실수로 삭제 (`deleted_at`만 채워짐) | 백업 불필요. `deleted_at = null`로 되돌림 (2단계 휴지통 기능 예정) |
| 특정 기록이 실제로 지워짐 / 잘못 수정됨 | **4절 부분 복구** |
| DB 전체 손상, 잘못된 migration, 프로젝트 삭제·정지 | **5절 전체 복구** |

---

## 4. 부분 복구 (일부 행만 되살리기)

1. 복원용 **staging 또는 새 임시 Supabase 프로젝트**를 준비하고 그 Session pooler 주소를 `RESTORE_DB_URL`로 둔다.

   ```powershell
   $env:RESTORE_DB_URL = "postgresql://postgres.<임시ref>:<password>@aws-0-<region>.pooler.supabase.com:5432/postgres"
   ```

2. 5-2절 명령으로 백업 전체를 임시 DB에 복원한다.
3. 임시 DB에서 필요한 행만 CSV로 뽑는다 (예: goals 1건).

   ```powershell
   psql $env:RESTORE_DB_URL -c "\copy (select * from public.goals where id = '<ID>') to 'goals_rows.csv' csv header"
   ```

4. 운영 DB에서 같은 id 행이 **없는지** 먼저 확인한다. 있으면 INSERT가 아니라 값 비교 후 UPDATE로 처리한다.
5. 운영 DB에 넣는다 (운영 주소는 `PROD_DB_URL`).

   ```powershell
   psql $env:PROD_DB_URL -c "\copy public.goals from 'goals_rows.csv' csv header"
   ```

6. 부모 행(예: `moksilgi_plans` → `moksilgi_goal_areas` → `moksilgi_detail_goals`)부터 순서대로 넣어야 외래키 오류가 나지 않는다.
7. 작업 후 임시 프로젝트는 일시정지/삭제, CSV 파일 삭제.

> LOCK 대상 테이블(`profiles`, `user_roles`, `invitations`, `coaching_relationships`, `weekly_logs`)을 운영에 직접 넣는 작업은 반드시 사전 승인 후 진행.

---

## 5. 전체 복구

### 5-1. 원칙

- **기존 운영 프로젝트에 덮어쓰지 말고, 새 Supabase 프로젝트에 복원**한 뒤 앱이 새 프로젝트를 보도록 환경변수를 바꾼다. 실패해도 원래 상태로 돌아갈 수 있다.
- 새 프로젝트는 기존과 **같은 리전**, 가능하면 **같은 Postgres 버전**으로 만든다.

### 5-2. 복원 명령 (staging/새 프로젝트)

```powershell
$env:RESTORE_DB_URL = "postgresql://postgres.<새ref>:<password>@aws-0-<region>.pooler.supabase.com:5432/postgres"
```

`auth_data.sql`이 **없는** 경우:

```powershell
psql --single-transaction --variable ON_ERROR_STOP=1 --file roles.sql --file schema.sql --command "SET session_replication_role = replica" --file data.sql --dbname $env:RESTORE_DB_URL
```

`auth_data.sql`이 **있는** 경우 (auth 데이터를 먼저):

```powershell
psql --single-transaction --variable ON_ERROR_STOP=1 --file roles.sql --file schema.sql --command "SET session_replication_role = replica" --file auth_data.sql --file data.sql --dbname $env:RESTORE_DB_URL
```

- `--single-transaction`이므로 중간에 오류가 나면 **전부 취소**된다 (반쯤 복원된 상태가 남지 않음).
- `roles.sql`에서 "role already exists" 오류가 나면 해당 줄을 지우고 다시 실행한다.

### 5-3. 복원 후 검증 (새 프로젝트 SQL Editor)

```sql
select 'auth.users' as t, count(*) from auth.users
union all select 'profiles', count(*) from public.profiles
union all select 'user_roles', count(*) from public.user_roles
union all select 'invitations', count(*) from public.invitations
union all select 'coaching_relationships', count(*) from public.coaching_relationships
union all select 'weekly_logs', count(*) from public.weekly_logs
union all select 'moksilgi_plans', count(*) from public.moksilgi_plans
union all select 'moksilgi_monthly_records', count(*) from public.moksilgi_monthly_records
union all select 'goals', count(*) from public.goals
union all select 'daily_records', count(*) from public.daily_records
union all select 'audit_logs', count(*) from public.audit_logs;
```

| 확인 항목 | 기준 |
|-----------|------|
| 위 행 수 | `manifest.txt`의 같은 테이블 행 수와 **일치** |
| RLS | Dashboard → Table Editor에서 주요 테이블 RLS **enabled** |
| 함수 | `accept_invitation`, `is_coach_for_coachee` 존재 |
| 로그인 | 새 프로젝트로 연결한 로컬 앱(`npm run dev`)에서 관리자·코치·코치이 각각 로그인 |
| 화면 | `/admin/users`, `/my-coaching`, `/coach-maker/moksilgi-progress` 정상 표시 |

**NO-GO:** 행 수 불일치, 로그인 실패, RLS 비활성 → 운영 전환하지 말고 원인 확인

### 5-4. 운영 전환

1. 새 프로젝트 Dashboard에서 Auth 설정 재확인: Site URL, Redirect URLs, SMTP(초대 메일), 이메일 템플릿 (**DB 덤프에 포함되지 않음**)
2. Vercel Environment Variables 교체: `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`
3. GitHub secrets 교체: `SUPABASE_URL`, `SUPABASE_ANON_KEY` (keepalive), `SUPABASE_DB_URL` (백업)
4. Vercel 재배포 → 5-3 로그인·화면 확인을 운영 주소에서 한 번 더
5. 기존 프로젝트는 최소 2주간 삭제하지 말고 일시정지만

---

## 6. 백업에 포함되지 않는 것

| 항목 | 대처 |
|------|------|
| Supabase Auth 설정 (Site URL, Redirect, SMTP, 템플릿) | 5-4에서 수동 재설정. 현재 값을 이 문서 하단이나 별도 메모에 기록해 둘 것 |
| Vercel/GitHub 환경변수 | 각 서비스에 그대로 남아 있음 |
| Storage 파일 | 현재 앱에서 사용하지 않음 (2026-12-11 기준). 사용 시작하면 별도 백업 필요 |

---

## 7. 정기 점검 (월 1회 권장)

- [ ] Actions에서 최근 7일 백업이 모두 성공했는지
- [ ] 가장 최근 백업을 내려받아 복호화되는지 (비밀번호 유효성 확인)
- [ ] 분기 1회: 임시 프로젝트에 5-2 전체 복원 리허설 후 프로젝트 삭제
