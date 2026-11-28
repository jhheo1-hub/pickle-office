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
| 🛠️ 작업실 | 칸반 보드(요청됨 / 진행 중 / 완료됨) + 담당 피클 배정, 공유 메모·링크 보드 |

상단 바에서 **내 상태**(대기 중 / 작업 중 / 회의 중 / 휴식 중 + 한 줄 메시지)를 바꾸고,
실시간 접속 인원, 다크·라이트 테마, 입장 PIN 변경, 나가기를 쓸 수 있습니다.
모바일 390px과 데스크톱 모두 지원합니다.

## 입장

입장 화면에서 ① 내 피클 이름 ② 캐릭터 자음·색상 ③ 방 입장 PIN 을 넣습니다.
PIN이 맞지 않으면 입장이 차단됩니다. PIN은 입장 후 상단 🔑 버튼에서 현재 PIN을 확인한 뒤 바꿀 수 있습니다.

한 번 입장한 브라우저는 **이름 · 자음 · 색상**을 `localStorage`(`pickle-office-profile`)에 기억해
다음 방문·새로고침 때 자동으로 채워 둡니다. 그래서 재방문 시에는 PIN만 입력하면 바로 입장됩니다.
**PIN은 저장하지 않습니다**(매번 직접 입력).

> PIN은 같은 오피스에 들어오는 피클을 가려내는 가벼운 출입문입니다(데이터 자체를 암호화하지는 않습니다).
> 민감한 개인정보는 이 화면 어디에도 저장하지 않습니다.

## 구성

```
index.html                     입장 화면 + 앱 셸
assets/style.css               테마·레이아웃 (라이트/다크, 반응형)
assets/app.js                  Firebase 실시간 로직과 화면 렌더링
.github/workflows/deploy.yml   GitHub Actions → GitHub Pages 배포
```

## 데이터 구조 (`/offices/main`)

```json
{
  "meta":        { "pin": "••••", "createdAt": 0, "updatedAt": 0 },
  "presence":    { "<clientId>": { "name": "", "initial": "ㅎ", "color": "#4f7cf7",
                                   "status": "idle|work|meeting|rest",
                                   "message": "", "zone": "seats|meeting|work|lounge",
                                   "joinedAt": 0, "lastSeen": 0 } },
  "agendas":     { "<agendaId>": { "title": "", "createdBy": "", "createdAt": 0 } },
  "rooms":       { "<agendaId>": { "chat": {...}, "votes": {...}, "pins": {...} } },
  "tasks":       { "<taskId>": { "title": "", "desc": "", "status": "todo|doing|done",
                                 "assignee": "", "by": "", "createdAt": 0 } },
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
