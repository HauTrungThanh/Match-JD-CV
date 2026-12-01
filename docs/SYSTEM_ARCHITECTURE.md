# Kiến trúc, dịch vụ AWS và workflow bàn giao

Repo mới: https://github.com/HauTrungThanh/Match-JD-CV. Init nền chung: 5c9c0b8d813dea8d817c9b0560b9c305ae08453b. Các SHA và biên bản AWS cũ trong tài liệu là bằng chứng của JD-Match-Cv; repo mới chưa deploy AWS.

Cập nhật 30/11/2026. D01–D04 đối chiếu bộ hình `fcj-internship-report/static/images/5-Workshop`; code và IaC quyết định trạng thái hiện có. D05 là quy trình nhập source vào repo mới Match-JD-CV. Init5c9c0b8 và ba nhánh local đã tạo; repo mới chưa deploy AWS.

## 1. Phân công theo gói công việc

13 file là tổng tài liệu chính còn lại. Công việc architecture gồm hạ tầng, bảo mật, giám sát, release và sơ đồ.

| Vai trò / nhánh dự kiến | Công việc chính | Đầu ra |
|---|---|---|
| Giao diện / `feat/ui-design` | Hấu Trung Thành: UI/UX, user journeys, design system, responsive/accessibility, frontend verification | UI diff, screen/request contract, demo checklist |
| Dữ liệu / `feat/auth-profile-docs` | Cao Thái Khang: data model, API/data authorization, profile/CV/application persistence and consistency | Data/API contracts, success/error/retry flows, IAM needs |
| Kiến trúc / `feat/worker-matching-comm` | Đỗ Anh Kiệt: application/AWS architecture, diagrams, SAM/CloudFormation, IAM, CI/package, monitoring, release/rollback | D01–D05 diagrams, IaC integration, deployment/operations handoff |

Frontend/backend cùng thiết kế dịch vụ liên quan và review flow phần mình. Architecture chịu trách nhiệm bản vẽ cuối. Đánh giá đóng góp bằng nhiệm vụ và đầu ra nghiệm thu.

## 2. Dịch vụ AWS và người phụ trách

Region **`ap-southeast-1` (Singapore)**; stack ứng dụng **`jd-match-cv-demo`**; stack artifact **`jd-match-cv-artifacts`**.

| Dịch vụ / logical resource | Người phụ trách chức năng | Architecture phụ trách hạ tầng |
|---|---|---|
| Lambda Function URL + `ApiFunction` | Frontend: static/request; backend: `backend/lambda.mjs`, `backend/web.mjs`, app auth/API | Runtime/role/URL trong `infra/template.yaml`; Node22/x86_64, API512MB/30s |
| DynamoDB `JobTable` | Backend: `backend/storage/aws-store.mjs`, `transactions.mjs`; key/access patterns/transaction/CAS/snapshot | On-demand, GSI `scope`/`secondary`, TTL `expires`, Streams `KEYS_ONLY` |
| S3 `CvBucket`, `CvBucketPolicy` | Backend: bytes CV/logo và quyền đọc qua API | Private bucket, Block Public Access, AES256, BucketOwnerEnforced, TLS-only |
| Streams + `ReviewWorker.Events.ApplicationInserted` | Backend: application INSERT filter, idempotency, lỗi từng record | Event source mapping: batch1, parallel1, retry3, max age3600s, failure destination |
| Lambda `ReviewWorker` | Backend: `backend/review-worker.mjs`, PDF/rubric snapshot/CAS kết quả | Node22/x86_64,512MB/60s, role và log group |
| SQS `ReviewFailureQueue`, policy | Backend: chẩn đoán lỗi và điều kiện khôi phục | Metadata lỗi mapping, mã hóa, TLS-only, retention14ngày; chưa có consumer redrive |
| IAM `ApiExecutionRole`, `ReviewWorkerRole` | Backend cung cấp action/resource cần dùng | Tách role, quyền tối thiểu; review policy theo table/index/object/log/stream/queue |
| CloudWatch: hai log group, ba alarm | Backend cung cấp lỗi/backlog; frontend cung cấp lỗi request/static | `MeasurementLogGroup`, `ReviewWorkerLogGroup`, `ReviewErrorsAlarm`, `ReviewBacklogAlarm`, `ReviewDeadLettersAlarm`; logs7ngày, chưa SNS action |
| SAM / CloudFormation | Cả nhóm review tác động phần mình | `infra/template.yaml`, `infra/artifacts.yaml`; dependency/change set/replacement/rollback |
| S3 `ArtifactBucket`, policy | Frontend/backend cung cấp build/runtime đúng bản | Private artifact, lifecycle30ngày, Retain; kiểm tra gói rollback còn tồn tại |
| AWS Budgets | Cả nhóm cung cấp giả định usage | Cảnh báo account-wide5USD/tháng đã ghi nhận, ngoài template ứng dụng; không hard cap |
| GitHub Actions (ngoài AWS) | Frontend/backend xử lý lỗi gate phần mình | `.github/workflows/local-quality.yml`, `scripts/package-aws.mjs`; CI kiểm tra/package, chưa tự deploy |

Architecture là người tích hợp chính `infra/template.yaml`. Backend có thể nhận sửa block dữ liệu/worker đã thống nhất; ghi resource/người sửa trong PR, bàn giao xong mới chuyển lượt. Frontend xác nhận static/Function URL contract. File chung stage theo hunk bằng `git add -p`.

## 3. D01 — Tổng thể AWS hiện có

```mermaid
flowchart TD
  B["Browser: khách / ứng viên / HR"] -->|HTTPS: SPA, static, API| U["Lambda Function URL"]
  subgraph APP["AWS ap-southeast-1 · jd-match-cv-demo"]
    U --> A["ApiFunction · app auth và nghiệp vụ"]
    A -->|Records và snapshot| D["DynamoDB JobTable · 2 GSI · TTL"]
    A -->|CV / logo| S["S3 CvBucket · private"]
    D -->|application INSERT| T["DynamoDB Streams · KEYS_ONLY"]
    T --> M["Lambda event source mapping"]
    M --> W["ReviewWorker · PDF"]
    W -->|Đọc PDF| S
    W -->|CAS kết quả| D
    M -.->|Hết retry hoặc quá tuổi record: metadata| Q["SQS ReviewFailureQueue"]
    A -.-> L["CloudWatch logs / metrics / 3 alarm"]
    W -.-> L
    Q -.->|Metric queue| L
  end
  CF["SAM / CloudFormation · Architecture"] -.->|Quản lý resources| A
  AB["S3 ArtifactBucket · stack jd-match-cv-artifacts"] -.->|Code artifact| CF
```

Frontend sở hữu browser/static; backend sở hữu nghiệp vụ/data/worker; architecture sở hữu IaC/IAM/vận hành và bản vẽ. CloudFormation quản lý toàn bộ resource trong template, cạnh tới API đại diện luồng triển khai code. AWS Budgets là cảnh báo cấp tài khoản, ngoài request path.

## 4. D02 — Web/API và nộp đơn

```mermaid
sequenceDiagram
  participant B as Browser
  participant A as API Lambda / Function URL
  participant S as S3 private CV/logo
  participant D as DynamoDB
  B->>A: GET SPA/static, tin và công ty công khai
  A-->>B: Static hoặc public projection
  B->>A: Đăng nhập, gửi yêu cầu có session
  A->>A: Session, role, origin, owner/company, validation
  alt Không có quyền hoặc dữ liệu không hợp lệ
    A-->>B: Lỗi an toàn, không lộ dữ liệu riêng
  else Ứng viên nộp đơn hợp lệ
    A->>S: Lưu bản file riêng cho đơn
    A->>D: Transaction tạo đơn và snapshot JD/rubric
    D-->>A: Thành công hoặc conflict
    A-->>B: Public application hoặc lỗi an toàn
  else HR đọc đơn đúng công ty
    A->>D: Đọc đơn được phép
    A-->>B: Private HR projection theo quyền
  end
```

Frontend cung cấp màn hình/request/loading/error; backend xác nhận contract và nhánh quyền; architecture vẽ luồng cuối. Function URL `AuthType: NONE`: endpoint công khai; app auth do backend thực hiện. Đơn giữ CV/JD version đã nộp, đổi CV mặc định không đổi file trong đơn.

## 5. D03 — Worker PDF, retry và lỗi

```mermaid
flowchart TD
  D["Application INSERT · DynamoDB"] --> F["Stream mapping · lọc application:"]
  F --> W["ReviewWorker"]
  W --> P{"Đơn tồn tại và reviewState=pending?"}
  P -->|Không| I["Bỏ qua an toàn"]
  P -->|Có| S["Đọc rubric snapshot và PDF private từ S3"]
  S --> R["reviewPdf · rubric / từ khóa"]
  R --> C["CAS cập nhật đơn · completed hoặc manual"]
  C --> OK["HR xem bằng chứng và tự quyết định"]
  S -.->|Lỗi xử lý| E["ReportBatchItemFailures · log record ID"]
  R -.->|Lỗi xử lý| E
  C -.->|Conflict chưa giải quyết| E
  E -.->|Thử lại qua mapping| F
  F -.->|Hết retry3 hoặc max age3600s| Q["SQS failure destination · metadata"]
  Q --> H["Điều tra và khôi phục theo runbook đã duyệt"]
  DOC["Đơn DOCX"] --> MAN["manual / unscored · HR xem thủ công"]
```

SQS là failure destination của **mapping**, không phải queue đầu vào worker. Worker kiểm tra trạng thái/identity trước CAS; tối đa4lần thử CAS mỗi xử lý, tách với retry3 của mapping. Parser có thể trả kết quả manual thay vì throw; lỗi xử lý chưa giải quyết mới đi đường retry. Chưa cấu hình consumer tự redrive. Score không tự tuyển/loại ứng viên.

## 6. D04 — IAM, bảo vệ dữ liệu và giám sát

```mermaid
flowchart TD
  U["Browser · session ứng dụng"] --> A["API kiểm tra role / owner / company"]
  A -.-> AR["IAM ApiExecutionRole"]
  AR -->|Table CRUD / condition; query 2 GSI| D["DynamoDB JobTable"]
  AR -->|Get / Put / Delete cv và logos| S["S3 private · AES256 · TLS-only"]
  W["ReviewWorker"] -.-> WR["IAM ReviewWorkerRole"]
  WR -->|Get / Update đơn và đọc stream| D
  WR -->|Get cv| S
  WR -->|SendMessage cho failure destination| Q["SQS · mã hóa ·14ngày · TLS-only"]
  AR -->|Ghi log API| L["CloudWatch · 2 log group ·7ngày"]
  WR -->|Ghi log worker| L
  W -.->|Metric Errors / IteratorAge| AL["CloudWatch · 3 alarm"]
  Q -.->|Metric visible messages| AL
  L -->|Tra cứu log khi điều tra| O["Architecture theo dõi · chưa SNS action"]
  AL --> O
  BU["AWS Budgets · cảnh báo account5USD/tháng"] -.-> O
```

IAM role cấp quyền AWS cho runtime; API kiểm tra quyền người dùng riêng. Logs/metrics cùng được quan sát tại CloudWatch; alarm lấy metric Lambda/SQS, không parse log để tạo metric trong template hiện tại. Log không chứa CV/token/nội dung riêng tư. Budget cảnh báo, không ngăn chi tiêu; alarm chưa gửi SNS. Chi tiết ở [SECURITY_DESIGN](SECURITY_DESIGN.md).

## 7. D05 — Nền chung, ba nhánh, PR và release

```mermaid
flowchart TD
  I["Repo nguồn JD-Match-Cv · snapshot sạch"] --> B["Repo mới Match-JD-CV · init5c9c0b8"]
  B --> F["frontend · nhập UI/static + flow request"]
  B --> K["backend · nhập API/data/worker"]
  B --> R["architecture · nhập IaC/IAM/CI + D01-D05"]
  F --> PF["PR frontend · Backend review contract"]
  K --> PK["PR backend · Frontend + Architecture review"]
  R --> PR["PR architecture · Frontend + Backend review flow"]
  PF --> G["CI đạt + review chéo + chủ repo duyệt merge"]
  PK --> G
  PR --> G
  G --> M["main · chốt release SHA"]
  M --> P["Architecture: artifact/hash, diff, chi phí, rollback"]
  P --> AP["Chủ repo duyệt phạm vi triển khai"]
  AP --> DEP["Architecture triển khai, theo dõi CloudFormation"]
  DEP --> V["Frontend kiểm tra UI · Backend kiểm tra API/worker"]
  V --> Z{"Đạt tiêu chí đã duyệt?"}
  Z -->|Có| DONE["Bàn giao URL / SHA / kết quả"]
  Z -->|Không| RB["Rollback theo kế hoạch đã duyệt"]
```

Repo nguồn có main2390f68 và snapshot local đã dọn docs, gồm R56. Repo mới có lịch sử Git riêng và hiện dùng `main` làm nhánh tích hợp. Các nhánh nhóm là `feat/ui-design`, `feat/auth-profile-docs` và `feat/worker-matching-comm`. Code được tự chứa trong repo; các commit nhập code giữ provenance. Repo mới chưa triển khai AWS. CI kiểm tra/package, không deploy tự động.

## 8. Quyết định và giới hạn

- Local: `backend/index.mjs`, `backend/web.mjs`, SQLite/private files, durable document worker trong `backend/processing`. Cloud: Lambda/DynamoDB/S3; CV/JD ingestion synchronous, review PDF application qua Streams. Hai môi trường không tự đồng bộ. Xem [PROCESSING_PIPELINE](PROCESSING_PIPELINE.md).
- Giữ modular monolith và stack hiện có. Template chưa có API Gateway, CloudFront, Cognito, VPC/NAT, OCR hoặc dịch vụ ML. Chủ đề lab/blog khác trong báo cáo không trở thành resource dự án.
- Public projection theo allowlist; rubric/weights/HR notes riêng tư. Candidate recommendation opt-in, dùng JD công khai; dữ liệu thiếu giữ unknown/null.
- ATS bốn trạng thái, CV version bất biến, CAS/transaction/history được giữ. Đổi schema/workflow cần migration/rollback được review.
- Trạng thái cloud/bằng chứng ở [PROGRESS](PROGRESS.md); chi phí/rollback ở [DEPLOYMENT_GUIDE](DEPLOYMENT_GUIDE.md). Sơ đồ mô tả code/hạ tầng, không chứng minh authenticated cloud E2E đã đạt.