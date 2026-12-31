# devcycle

할 일 하나를 적으면 **설계 → Codex 반박 → 구현 → Codex 검토 → PR → CI 확인**까지 이어서 진행하는 Claude Code 플러그인입니다. 코드는 Claude 만 고치고, Codex 는 읽기 전용으로 검토만 합니다. 사람은 push 하기 전에 보고를 읽고 한 번 정합니다.

> 0.2.1 초안입니다. 바뀐 것은 [CHANGELOG.md](CHANGELOG.md) 에 있습니다.

## 설치

PowerShell 이나 터미널에서 한 줄:

```
claude plugin install devcycle --marketplace fyrberne/devcycle
```

켜 둔 Claude Code 가 있으면 `/reload-plugins` 를 입력합니다. 프로젝트에 설정 파일을 만들 필요 없이 바로 쓸 수 있습니다.
새 버전은 `claude plugin update devcycle@p-u-r-y`, 지우기는 `claude plugin uninstall devcycle@p-u-r-y` 입니다.

필요한 것: Node 20 이상, git, 로그인한 [GitHub CLI](https://cli.github.com) 와 [Codex CLI](https://github.com/openai/codex). 따로 설치할 npm 패키지는 없습니다.

## 쓰는 법

```
/devcycle:run 목록 화면에서 검색어를 지워도 결과가 그대로야. 지우면 전체가 보이게 해줘
```

처음에는 **PR 에서 멈춥니다**. CI 통과 뒤 자동으로 합치게 하려면, 또는 무언가 막히면 `/devcycle:setup` 을 실행하세요.

진행 상황은 `.work/progress.log` 에 붙습니다. 옆 창에서 보려면:

```powershell
Get-Content .work\progress.log -Wait -Tail 40 -Encoding UTF8
```

## 설정 (`.devcycle.json`, 없어도 됩니다)

| 이름 | 뜻 | 처음 값 |
| --- | --- | --- |
| `base` | 합칠 브랜치 | 저장소의 기본 브랜치 |
| `checks` | 합치기 전에 모두 통과해야 하는 CI 검사 이름 | 기본 브랜치에서 최근에 돈 검사 |
| `merge` | CI 통과 뒤 자동으로 합칠지 | `false` (PR 에서 멈춤) |
| `stopPaths` | 고치면 합치지 않고 멈출 파일. `/` 로 끝나면 폴더 | CI, 규칙 파일, DB 마이그레이션 |
| `review` | Codex 모델(`model`)과 검토 강도(`effort`). 비어 있으면 `~/.codex/config.toml` 의 값, 그것도 없으면 Codex 의 기본 모델과 `high` | |

확인하는 명령과 검토 규칙은 프로젝트의 `AGENTS.md` 에서 읽습니다.

## 지키는 것

- **검토하지 않은 것을 검토했다고 하지 않습니다.** Codex 가 실패하거나 빈 답을 주면 멈춥니다.
- **확인한 커밋만 합칩니다.** 검사가 하나라도 없거나, 건너뛰었거나, 실패하면 합치지 않습니다.
- **자기 규칙을 스스로 바꿔 합치지 않습니다.** `.devcycle.json` 을 고친 PR 은 늘 사람이 합칩니다.
- **push 전에 묻습니다.** devcycle 로 작업 중인 프로젝트에서는 auto 모드여도 push·태그·합치기 전에 확인 창이 뜹니다. 확인 창을 거친 기록이 없으면 자동으로 합치지 않습니다.
- **PR 에 검토 결과가 늘 남습니다.** 지적 수, 고친 것과 받아들이지 않은 이유, 모델을 기록에서 옮깁니다. 검토하지 않았거나 검토 뒤에 코드가 바뀌었으면 그렇게 적고, 자동으로 합치지 않습니다.
- **Codex 는 보낸 글만 봅니다.** 명령 실행·이미지 읽기·연결된 앱·MCP 를 끄고 빈 폴더에서 돌립니다. 명령 실행을 끌 수 없는 버전이면 보내지 않습니다.
- `.env`, 개인 키 같은 이름의 파일은 보내지 않고, 글 안의 비밀값처럼 보이는 것은 `[가림]` 으로 바꿉니다.

## 막아 주지 못하는 것

- **비밀값을 모두 찾지는 못합니다.** 이름과 모양으로만 찾습니다. 비밀값은 저장소에 두지 마세요.
- **push 확인 창은 실수를 막는 장치입니다.** 일부러 숨긴 명령까지 막지는 못합니다. 기준 브랜치에 PR 과 CI 통과를 요구하는 GitHub 규칙을 함께 켜세요.
- **코드가 Anthropic 과 OpenAI 양쪽으로 전송됩니다.** 회사 코드에 쓰기 전에 회사 정책을 확인하세요.
- Claude 는 사용자의 권한으로 명령을 실행합니다. 믿을 수 없는 저장소에서는 쓰지 마세요.

## 기록 (`.work/`, git 에 올라가지 않음)

| 파일 | 내용 |
| --- | --- |
| `progress.log` | 옆 창에서 보는 진행 상황 |
| `runs.jsonl` | 검토(모델·강도·지적 수·초), 지적 처리, push 확인을 기다린 시간(`waited`, 초), CI 결과 |

## 개발

```
node --test test/devcycle.test.mjs
claude plugin validate .
```
