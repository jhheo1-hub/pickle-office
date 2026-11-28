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
실시간 접속 인원, 다크·라이트 테마, 입장 PIN 변경, 나가기를 쓸 수 있습니다.
모바일 390px과 데스크톱 모두 지원합니다.

## 입장

입장 화면에서 ① 내 피클 이름 ② 캐릭터 자음·색상 ③ 방 입장 PIN 을 넣습니다.
PIN이 맞지 않으면 입장이 차단됩니다. PIN은 입장 후 상단 🔑 버튼에서 현재 PIN을 확인한 뒤 바꿀 수 있습니다.

- **PIN은 평문으로 저장하지 않습니다.** 입력한 PIN을 `SHA-256("pickle-office-v1:" + PIN)` 해시로 바꿔
  `/offices/main/meta/pinHash`(64자)에만 저장하고, 입장·변경 때 해시끼리 비교합니다.
  코드에도 기본 PIN 상수가 없습니다(예전 `const DEFAULT_PIN` 제거).
- 예전 평문 `meta/pin` 값이 DB에 남아 있으면 **처음 접속할 때 자동으로 해시로 1회 이전**하고 평문은 지웁니다
  (PIN 값은 그대로 유지되어 기존 참여자가 잠기지 않습니다).
- `meta/pinHash`가 아직 없는 새 오피스는 입장 화면이 **"새 PIN 정하기"** 모드로 바뀌어,
  새 PIN과 확인용 PIN을 두 번 받아 정합니다. 정해진 기본값은 없습니다.

한 번 입장한 브라우저는 **이름 · 자음 · 색상**을 `localStorage`(`pickle-office-profile`)에 기억해
다음 방문·새로고침 때 자동으로 채워 둡니다. 그래서 재방문 시에는 PIN만 입력하면 바로 입장됩니다.
**PIN은 저장하지 않습니다**(매번 직접 입력).

> PIN은 같은 오피스에 들어오는 피클을 가려내는 가벼운 출입문입니다(데이터 자체를 암호화하지는 않습니다).
> 민감한 개인정보는 이 화면 어디에도 저장하지 않습니다.

## 보안 · Firebase 규칙

이 페이지는 정적 페이지라 PIN 확인이 브라우저에서 이뤄집니다. 따라서 **PIN 해시 전환만으로는
데이터가 숨겨지지 않습니다.** DB를 실제로 잠그려면 Firebase 콘솔의 규칙을 함께 적용해야 합니다.

### 1단계 — 바로 적용 (코드 수정 불필요)

`pickle-office-deff0` → Realtime Database → 규칙에 `firebase-rules.json` 내용을 붙여넣습니다.

- 루트 `/.json`·`/.json?shallow=true` 같은 **전체 덤프를 차단**하고 `/offices/main` 하위 경로만 연다.
- `meta/pinHash`는 64자 해시만 허용한다(평문 PIN 재유입 차단).

> 남는 한계: `/offices/main/tasks.json`처럼 경로를 직접 지정하면 여전히 읽힌다(무인증).

### 2단계 — 진짜 잠금 (Firebase Auth 연동, 선택)

1. Firebase 콘솔 → Authentication → Sign-in method → **Email/Password** 사용 설정
   (익명 로그인은 켜지 않습니다).
2. Users → **사용자 추가**로 공용 계정 1개 생성(예: `office@pickle-office-deff0.firebaseapp.com`,
   비밀번호는 6자 이상 — 4자리 PIN을 쓸 수 없으므로 `PIN + 고정 접미사` 형태로 만듭니다).
3. 규칙의 `offices/main`에 `.read`/`.write`를 `auth != null`로 바꿉니다.
4. 앱에 Firebase Auth 로그인(`signInWithEmailAndPassword`)과 PIN 변경 시 비밀번호 갱신을 넣습니다.

3~4단계는 앱 코드 수정이 필요하므로 별도 작업으로 진행합니다.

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
  "meta":        { "pinHash": "<64자 SHA-256 해시>", "pinUpdatedAt": 0, "createdAt": 0, "updatedAt": 0 },
  "presence":    { "<clientId>": { "name": "", "initial": "ㅎ", "color": "#4f7cf7",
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
