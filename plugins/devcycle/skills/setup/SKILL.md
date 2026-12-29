---
description: 막혔을 때 준비 상태를 점검하고, 원하면 자동 합치기를 켠다. 꼭 할 필요는 없다
disable-model-invocation: true
allowed-tools: Bash(node "${CLAUDE_PLUGIN_ROOT}/scripts/devcycle.mjs" *), PowerShell(node "${CLAUDE_PLUGIN_ROOT}/scripts/devcycle.mjs" *)
---

1. `node "${CLAUDE_PLUGIN_ROOT}/scripts/devcycle.mjs" check --codex` 를 실행한다. Codex 를 짧게 한 번 불러 본다.
2. 결과를 그대로 보여 주고, ✗ 마다 사용자가 할 명령을 알려 준다. 설치와 로그인은 대신 하지 않는다.
   모델 때문이면 쓸 수 있는 모델을 물어 `~/.codex/config.toml` 의 `model` 에 적자고 제안하고, 좋다고 하면 고친 뒤 1을 다시 한다.
3. 지금은 PR 에서 멈춘다고 알리고, CI 통과 뒤 자동으로 합치고 싶은지 묻는다. 아니라고 하면 여기서 끝낸다.
4. 그렇다고 하면 같은 스크립트로 `init` 을 실행하고, 만들어진 `.devcycle.json` 의 `checks` 를 보여 준 뒤 `merge` 를 `true` 로 바꾼다.
   브랜치에 커밋해 PR 로 올린다. 이 PR 은 사용자가 직접 합친다.
