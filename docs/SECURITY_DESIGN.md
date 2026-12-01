# Security và privacy boundaries

As-Is findings from source review, not penetration test. CV contains PII. Threat model and permission boundary take priority over UI hiding.

| Asset | Threat | Current control seen | Gap / next verification |
|---|---|---|---|
| Session/password | theft, brute force, fixation | scrypt salt/verifier, opaque hash session, HttpOnly Secure `__Host-` on https, same-origin mutations, throttle, credentialVersion | no external pen test; rate limit persistence/cloud isolation |
| CV/logo object | IDOR, public leakage | private S3/local; candidate owner + cv/version relationship; company scope for HR; no-store PDF/JSON, PDF nosniff/sandbox | no independent malware scan; retained versions not hard delete |
| Private rubric/evidence | candidate exposure | public-job allowlist, public application projection, privateApplication only owned HR route | every future endpoint needs projection test |
| Company tenant | HR cross-tenant | hasCompanyAccess/ownedJob and CAS versions | audit all new operations; role prefix admin is HR, not global admin |
| Upload/parser | polyglot/parser bomb/OCR abuse | PDF bounds/eval disabled; local isolated worker thread with timeout15s, durable lease/retry and safe errors | not OS memory sandbox/malware scan; cloud document worker not integrated |
| Operator/CV | role escalation, unlogged PII access | separate administrator, public signup denied, explicit cv:read, reason enum and audit before bytes; no role update API | operator bootstrap local only; no immutable external audit store or production pen test |
| Recommendation | unintended processing/data leak | explicit opt-in false, default CV requirement, public projection, deadline eligibility; Draft excluded | request reparses file, reads all jobs, lacks cache |
| Logging | CV/credential leakage | worker logs only event + record identifier in failure handler | review API logs; no raw errors/text/tokens/phone/email |
| AWS identity | privilege escalation/cost | FunctionURL app auth; scoped per-path object permissions and table index | no live policy scan in this task; alarms no SNS action |

## Non-negotiable contract

Backend authorization on every resource. Candidate must own CV/application/profile; HR membership must grant company/job; admin must be distinct least-privilege role before use. Default deny unknown roles/routes. Public API is explicit allowlist. Use parameter/input validation and output projection. No raw PDF, token, password, email, phone or extracted contact in normal logs. Internal rubric/weights/HR notes stay private; candidate reasons cite public JD. Score never auto decides hire/reject. No protected personal attributes.

## Testing checklist

401 no session; 403 wrong role/origin; 404 other tenant; ownership after legacy lookup; guess IDs; expired/revoked session; stale compare-and-swap; simultaneous transitions; oversize/malformed PDFs, PDF polyglot; rate limit; output schema asserts forbidden fields absent. Future worker idempotency, lease expiry, bounded retry/DLQ. Traces use synthetic IDs/data. Do not test reference's public endpoint.

## Data lifecycle questions before migration

Define candidate deletion, withdrawn application legal retention, CV version retention, processing output/retry retention, log retention and account export. Current template has DynamoDB TTL for session/reset/rate but not comprehensive CV retention. S3 lifetime/backups and object deletion need explicit policy. Encrypt-in-transit; S3 SSE-S3 currently. Choose KMS only with key cost/access/rotation plan. Never put secret in `infra/template.yaml` source.

audit retention90 ngày dùng expires/TTL + filter query, không API sửa/xóa; không đảm bảo storage administrator không sửa DB trực tiếp. CV support audit là access-intent trước file read, không chứng minh người dùng đã đọc hết PDF. Các thao tác HR giữ private ATS history, không trộn note vào operator audit. Transaction job guard dùng ConditionCheckItem trên đúng bảng; quyền đã có trong template/rollout main. Cloud nghiệp vụ vẫn cần nghiệm thu end-to-end riêng.

notification inbox candidate-only loại HR note/rubric/score/object keys; state+delivery/settings transaction, request replay dedupe. Conversation chỉ candidate/application owner và HR job/company hiện tại; operator không mặc nhiên đọc. Guard company/job khi HR ghi, cross-tenant404, settings CAS, chunk/page/cursor/capacity bounds, receipt monotonic/account private. Text hiển thị bằng React escaping, không dangerouslySetInnerHTML/HTML/files. Không log nội dung, gửi email hoặc tìm user để nhắn ngoài application. Tests có lost-response/pre-commit fault, opt-out và revoked-membership races; chưa production pentest hoặc cloud scale test.
