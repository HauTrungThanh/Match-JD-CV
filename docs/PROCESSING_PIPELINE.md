# CV/JD và xử lý tài liệu

## Định dạng và quyền

CV PDF/DOCX tối đa3MiB; PDF tối đa40trang/120.000ký tự. DOCX text-only có kiểm tra ZIP/XML và giới hạn expansion; không OCR hoặc xử lý macro. Source/private result chỉ owner hoặc HR có quyền theo đơn/công ty được đọc qua API tương ứng. File DOCX trả attachment, PDF có no-store/nosniff/sandbox.

CVVersion giữ source bất biến, parser/taxonomy version và evidence/warnings. Thiếu dữ liệu trả unknown/null, không tự suy diễn kỹ năng hoặc kinh nghiệm. Đơn giữ đúng file/version đã nộp. JD draft riêng tư, kết quả parse không tự publish hoặc tạo rubric; HR phải kiểm tra và xác nhận exact revision.

## Local durable processing

```mermaid
sequenceDiagram
  participant B as Browser
  participant A as Local API
  participant S as SQLite và private files
  participant W as Worker process
  participant T as Parser thread
  B->>A: Upload CV/JD đã kiểm tra
  A->>S: Lưu source và transaction document/task
  A-->>B: Pending và taskId
  W->>S: Page task, CAS claim lease
  W->>T: Parse source hash/version đã kiểm tra
  T-->>W: Structured data hoặc safe error
  W->>S: Private result và atomic completion
  B->>A: Đọc trạng thái owner-scoped
```

- Task identity là SHA256 của type/owner/company/document/sourceHash/sourceType/parser/taxonomy/policy versions; API không trả source key/hash/token/private result reference.
- Pending → Processing → Completed; retryable error trở lại Pending với backoff1s/2s, tối đa3attempts; permanent/hết retry thành Failed/deadLetter local.
- Lease45s và fencing token, worker cũ không finalize; expired lease/restart được polling reconciler xử lý.
- Queue page25, tối đa100; một parser/worker mặc định. Parser thread timeout15s, V8 heap/stack giới hạn; đây không phải OS sandbox hoặc malware scanner.
- JD revision tăng khi hoàn tất; save/publish trước Completed trả409. manualFields do HR nhập được giữ, suggestions không ghi đè.
- Source/output khi outcome không rõ được giữ; chưa tự purge orphan hoặc PII retention toàn diện.

Server local khởi động worker process; có thể chạy worker riêng với cùng đường dẫn data:

```powershell
node backend/index.mjs --data .local/synthetic-processing --port 4193 --no-worker
npm.cmd run worker:local -- --data .local/synthetic-processing
```

Worker --once chỉ xử lý một page, không có nghĩa drain toàn bộ retry. Không dùng worker local với AWS store.

## AWS và application review

Cloud document task/worker mới chưa tích hợp. CV/JD ingestion theo đường synchronous hiện có; worker review application PDF từ DynamoDB Streams là đường khác. DOCX application luôn manual/unscored và không gửi pending PDF review cho worker cũ. SQS chỉ nhận metadata lỗi khi stream mapping hết retry.

Legacy rubric/recommendation là các pipeline riêng, không gọi là semantic matching. Xem [MATCHING_ALGORITHM](MATCHING_ALGORITHM.md), [DATA_MODEL](DATA_MODEL.md) và [API_DOCUMENTATION](API_DOCUMENTATION.md).
