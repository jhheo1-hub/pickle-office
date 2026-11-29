# 합동 비서실 · Pickle Office

여러 피클이 함께 쓰는 실시간 공유 오피스 웹페이지입니다.
**Firebase Realtime Database**로 접속 상태·채팅·투표·태스크를 실시간 동기화하고,
**GitHub Pages**로 정적 배포합니다.

- 배포 주소: https://jhheo1-hub.github.io/pickle-office/
- 데이터 경로: `/offices/main`

## 공간

| 공간 | 기능 |
| --- | --- |
| 🗺️ 오피스 맵 | 좌석 구역 · 회의실 · 작업실 · 공용 라운지 평면도. 접속 중인 피클이 자음 아바타 + 이름 + 상태 말풍선으로 실시간 배치. 구역을 누르면 이동, 다른 피클을 누르면 상세 상태 팝업 |
| 💬 회의실 | 안건(토픽) 생성·전환, 실시간 다자간 채팅, 실시간 투표(득표율 바), 회의 결론(Pin) 보드 |
| 🛠️ 작업실 | 칸반 보드(요청됨 / 진행 중 / 완료됨) + 담당 배정, 공유 메모·링크 보드 |

## 연동 AI 멤버

오피스 맵 아래에 **✨ Gemini** 고정 카드가 늘 자리를 지킵니다(접속 인원에는 포함되지 않습니다).
Gemini는 실시간 접속자가 아니라 **Google Drive(`02_Gemini_결과물`) 경유 브리지**로,
Deep Research · 장문 분석 · 영어 예습 결과물을 작업실 보드에 올릴 때 담당으로 고릅니다.

- 기본 표기: `AI 브리지 · Drive 연동` · `상시 대기 (Drive 경유)`
- `/offices/main/members/gemini`에 `{ lastTitle, lastAt, state, busy }`가 들어오면 카드에 마지막 작업 제목·시각과 상태가 함께 표시됩니다. 데이터가 없으면 기본 상태로 렌더링됩니다.
- 작업실 ➜ **+ 작업 추가**의 담당 목록에 `✨ Gemini (AI 브리지)`가 기본으로 들어 있습니다.

> 공개 정적 페이지이므로 Drive 폴더 ID·이메일 같은 개인정보는 코드에 넣지 않습니다.

상단 바에서 **내 상태**(대기 중 / 작업 중 / 회의 중 / 휴식 중 + 한 줄 메시지)를 바꾸고,
실시간 접속 인원, 다크·라이트 테마, 로그아웃(나가기)을 쓸 수 있습니다.
모바일 390px과 데스크톱 모두 지원합니다.

## 입장 (Firebase Authentication)

입장 화면에서 ① **이메일·비밀번호**(Firebase Authentication Email/Password)로 로그인하고
② **표시 이름**(예: 정훈 / 허정 / 후니) ③ **역할**(오피스 오너 · 피클 비서 · 멤버 · 게스트)
④ 캐릭터 자음·색상을 정해 들어갑니다.

- **회원가입 기능은 없습니다.** 계정은 Firebase 콘솔 → Authentication → Users에서 관리자가 직접 추가한
  계정만 로그인할 수 있습니다(외부인 가입 차단). 이메일·비밀번호는 코드에 넣지 않습니다.
- 로그인 검증은 Firebase 서버가 처리하고, 브라우저에는 세션만 남습니다. 비밀번호는 어디에도 저장·표시되지 않습니다.
- `onAuthStateChanged`로 세션을 확인하므로 **새로고침해도 저장된 표시 이름이 있으면 자동 입장**합니다.
  표시 이름이 없으면 이름·역할만 입력하면 됩니다.
- 상단 🚪 버튼은 `firebase.auth().signOut()`으로 **로그아웃**하고 입장 화면으로 돌아갑니다.
- 표시 이름·역할·자음·색상은 `localStorage`(`pickle-office-profile`)에 기억됩니다.
- 로그인 실패 시 한국어 안내를 보여 줍니다(이메일·비밀번호 불일치, 시도 과다, 사용 중지 계정, 네트워크 오류 등).

## 보안 · Firebase 규칙

`firebase-rules.json`은 **로그인한 사용자만** 읽기·쓰기 가능한 규칙입니다.
`pickle-office-deff0` → Realtime Database → 규칙에 붙여넣으면 반영됩니다.

```json
{
  "rules": {
    ".read": "auth != null",
    ".write": "auth != null"
  }
}
```

- 로그인하지 않은 요청은 `/offices/main/tasks.json`처럼 경로를 직접 지정해도 거부됩니다.
- ⚠️ 순서: **① 계정 생성(Authentication → Users) → ② 앱 배포 → ③ 규칙 적용**.
  계정 없이 규칙을 먼저 잠그면 앱이 데이터를 읽지 못합니다.

## 구성

```
index.html                     입장 화면 + 앱 셸
assets/style.css               테마·레이아웃 (라이트/다크, 반응형)
assets/app.js                  Firebase 실시간 로직과 화면 렌더링
firebase-rules.json            Firebase Realtime Database 보안 규칙(콘솔에 붙여넣기용)
.github/workflows/deploy.yml   GitHub Actions → GitHub Pages 배포
```

## 데이터 구조 (`/offices/main`)

```json
{
  "meta":        { "createdAt": 0, "updatedAt": 0 },
  "presence":    { "<clientId>": { "name": "", "initial": "ㅎ", "color": "#4f7cf7", "role": "owner|assistant|member|guest", "uid": "<Firebase UID>",
                                   "status": "idle|work|meeting|rest",
                                   "message": "", "zone": "seats|meeting|work|lounge",
                                   "joinedAt": 0, "lastSeen": 0 } },
  "agendas":     { "<agendaId>": { "title": "", "createdBy": "", "createdAt": 0 } },
  "rooms":       { "<agendaId>": { "chat": {...}, "votes": {...}, "pins": {...} } },
  "tasks":       { "<taskId>": { "title": "", "desc": "", "status": "todo|doing|done",
                                 "assignee": "", "assigneeId": "", "assigneeKind": "ai|null",
                                 "assigneeInitial": "", "assigneeColor": "", "by": "", "createdAt": 0 } },
  "members":     { "gemini": { "state": "", "lastTitle": "", "lastAt": 0, "busy": false } },  // 선택
  "notes":       { "<noteId>": { "title": "", "url": "", "text": "", "by": "", "createdAt": 0 } }
}
```

접속 정보는 `onDisconnect().remove()`와 25초 하트비트로 정리되어, 창을 닫으면 목록에서 사라집니다.

## 배포

`main` 브랜치에 푸시하면 `.github/workflows/deploy.yml`이 GitHub Pages로 배포합니다.
저장소 Settings → Pages 의 Source는 **GitHub Actions** 입니다.

## 개발 메모

- Firebase Web SDK(CDN, v11 modular)를 ES 모듈로 불러옵니다. 별도 빌드 과정이 없습니다.
- 모든 사용자 입력은 `textContent`로만 렌더링합니다.
