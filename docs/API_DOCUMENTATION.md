# API contracts — As-Is

Nguồn runtime: `backend/api.mjs`, `companies.mjs`, `profile.mjs`; frontend types `frontend/src/shared/model.ts`. Cùng origin; mutation cần Origin khớp. Cookie session HttpOnly; client không chọn role để vượt quyền. Chưa version prefix/OpenAPI; cursor jobs local và operator paging đã có, AWS jobs giữ legacy.

JSON frontend client có timeout35s bao gồm body, giữ navigation AbortSignal và không tự retry ghi; malformed JSON2xx báo lỗi thay vì biến thành session null. Timeout có thể xảy ra sau khi server đã lưu, cần kiểm tra dữ liệu trước thử lại. Raw operator file-download không dùng JSON helper. Contract engineV2/ATS7/admin moderation chưa triển khai theo PROJECT_SCOPE; không tạo API giả.

## Public và authentication

| Method / path | Payload | Response / lưu ý |
|---|---|---|
| GET `/api/jobs` | — | `PublicJob[]`, newest publishedAt; không criteria/ownerId; pagination frontend |
| GET `/api/companies` | — | Public company list, profile/logo/jobCount |
| GET `/api/company-logos/:id/:version` | — | Public logo bytes; id64hex/version32hex |
| GET `/api/session` | cookie | Account hoặc null |
| GET `/api/auth/options` | — | `{demo:boolean}` |
| POST `/api/auth/register` | `{name,email,password,role?}` | 201 Account + cookie; chỉ candidate |
| POST `/api/auth/login` | `{email,password,remember?}` | 200 Account + cookie; remember boolean |
| POST `/api/auth/logout` | — | null, xóa session/cookie |
| POST `/api/auth/forgot-password` | `{email}` | 202 `{sent:true}` hoặc 503 chưa có sender; không tiết lộ email tồn tại |
| POST `/api/auth/reset-password` | `{token,password}` | `{reset:true}`, invalidate credentials/session |
| POST `/api/auth/demo` | `{role}` | Chỉ khi demoAccounts được cấu hình; không auth shortcut production mặc định |

Account projection `{id,name,email,role}`. Role thực tế candidate/recruiter. PublicJob: `{id,title,department,location,summary,responsibilities,company,workMode,employmentType,overtime,salary,schedule,address,requirements,benefits,experience,publishedAt,applicationDeadline}`. Dates `string ISO | null`, optional legacy descriptive fields theo frontend type. Không trả criteriaVersion/criteriaLocked/criteria/ownerId.

Response có `applicationAvailability:{accepting:boolean,reason:open|expired|invalid-deadline|invalid-time}`. Đây là snapshot từ policy deadline raw; ngày raw không hợp lệ có thể projection thành null nhưng accepting vẫn false. Missing deadline giữ legacy open, ngày hợp lệ tính hết ngày VN. GET vẫn giữ tin expired cho lịch sử; POST application trả409 nếu expired/invalid, kể cả khi upload/parse đi qua midnight. Recommendations bỏ các tin đó.

## Signed-in candidate / profile

| Method / path | Contract | Quyền |
|---|---|---|
| GET/PATCH `/api/profile` | PersonalProfile / fields name,phone + role fields | Chỉ tài khoản hiện tại, PATCH CAS |
| POST `/api/profile/cv` | multipart `cv` PDF/DOCX <=3MiB; 201 fileName/uploadedAt | Candidate; compatibility upload thêm CV, không xóa file cũ |
| GET `/api/profile/cv` | Private PDF/DOCX attachment, MIME đúng/no-store | Candidate owner |
| GET `/api/profile/recommendations` | `{job:PublicJob,score,matchedTerms}[]` | Candidate opt-in + CV; off403/noCV409/unreadable422 |
| POST `/api/applications` | multipart `jobId`, `cv` PDF/DOCX; 201 Application | Candidate; duplicate409, invalid file400/413/415; DOCX manual/unscored |
| GET `/api/applications` | `Application[]` newest submittedAt | Chỉ candidate hiện tại |

PersonalProfile thêm phone, positionTitle(HR), location/desiredTitle/recommendationsEnabled(candidate), cv metadata hoặc null. PATCH candidate phải gửi recommendationsEnabled boolean; mặc định false khi tạo account. Application public `{id,jobId,candidateId,candidateName,fileName,submittedAt,status}`; không evidence/review/rubric.

## Recruiter — tiền tố `admin` hiện tại

| Method / path | Contract | Quyền / đồng thời |
|---|---|---|
| GET/POST `/api/admin/jobs` | Private Job[] / NewJob + confirmed:true → 201 Job | Recruiter owner/member; nhập tay phải xác nhận |
| PATCH `/api/admin/jobs/:id/criteria` | `{criteriaVersion,criteria:[{label,weight,required}]}` → Job | Chưa có application, tổng100; stale/locked409 |
| GET `/api/admin/jobs/:id/applications` | PrivateApplication[] gồm `statusHistory` | Owned job/company; history private HR |
| GET cùng path `?withJob=1` | `{job:Job,items:PrivateApplication[]}` | Rubric đọc sau list; frontend dùng snapshot để rank |
| PATCH `/api/admin/applications/:id` | `{status,note?,requestId?}` → PrivateApplication | Owned application; forward-only CAS; same request retry không append lần hai; note tối đa500 ký tự |
| GET `/api/admin/applications/:id/cv` | PDF/DOCX attachment đúng MIME, no-store | HR có quyền job; unauthorized candidate403/otherHR404 |
| GET `/api/admin/companies` | Managed CompanyProfile[] | Recruiter scope |
| PATCH `/api/admin/companies/:id` | CompanyInfo + profileVersion | Owner/member; CAS stale409 |
| POST `/api/admin/companies/:id/logo` | multipart `logo`, PNG tối đa1MiB; UI chuyển ảnh gốc thành PNG vuông trước gửi | Owner/member; server kiểm tra PNG/dimensions/size |
| GET/POST `/api/admin/companies/:id/members` | Member[] / `{email}` → invite | HR cùng công ty; invitation expiry7ngày |

Private Job thêm criteria, criteriaVersion/Locked. PrivateApplication thêm evidence `{[criterionId]:{status,quote?,source?}}`, manualReview, hasCv, criteriaVersion, optional reviewState pending/completed/manual, và ATS history. Candidate/public response không nhận rubric, note hay history. Không expose storage JSON nguyên bản.

F03 bổ sung `assessment`: algorithmVersion=`rubric-evidence-v1`, criteriaVersion, score(number|null), status(qualified|missing|manual|pending), reason, requiredMatched/Count, matchedWeight/totalWeight và criteria[{id,status,points,maxPoints,required}]. Chỉ HR cùng tenant nhận assessment qua GET inbox hoặc PATCH status; candidate/public projections tuyệt đối không trả field này. Pending/manual/invalid/version mismatch score=null. Dữ liệu response được tính từ locked rubric/snapshot khi đọc, không ghi assessment vào application record.

NewJob dùng title/company/department/location/summary/responsibilities và fields mô tả công khai, schedule{days,start,end}, criteria không id, applicationDeadline tùy chọn. Server cấp id/publishedAt/criteria ids. UI không được gửi publishedAt để sửa ngày đăng.

## Company invitations

GET `/api/company-invites/:token` trả email/companyName cho token hợp lệ, có throttle. POST `/api/company-invites/register` nhận token/name/password, tạo HR cho email được mời; POST `/api/company-invites/login` nhận token/password, xác minh HR email lời mời. POST `/api/company-invites/accept` nhận token, cần recruiter session email khớp. Token secret không ghi log hay dùng URL mẫu thật trong tài liệu.

## Lỗi và workflow

JSON `{error:string}`: 400 validation, 401 chưa auth, 403 sai role/origin, 404 không tồn tại/không sở hữu, 409 conflict, 413 size, 415 content type, 422 không đọc được CV, 429 throttle, 500 lỗi nội bộ. Message hiển thị tiếng Việt; chưa có error code/requestId chuẩn hóa.

F01: đích không hợp lệ400; trạng thái hiện tại không nhận diện409; backward409; same-state200 không ghi; forward200 và conditional write. Cho phép bỏ qua bước tiến như hiện tại. API vẫn kiểm tra ownership trước policy. Concurrent change409, client tải lại.

## Thư viện CV

- GET/POST `/api/cvs`: list CV đang hiện / multipart `cv` tạo CV; bản đầu tự mặc định. Candidate only. Tối đa20 CV đã tạo kể cả tombstone,20 versions/CV.
- PATCH `/api/cvs/:id`: JSON `{revision,name?,isDefault?:true}`. DELETE cùng path: `{revision}` xóa khỏi thư viện, không xóa file/versions đã lưu. Stale409; sai owner404.
- GET/POST `/api/cvs/:id/versions`: lịch sử metadata / multipart `cv,revision` thêm phiên bản bất biến.
- GET `/api/cvs/:id/versions/:versionId/file`: owner-only inline PDF, DOCX luôn attachment; `?download=1` attachment, MIME đúng/no-store/nosniff/sandbox. Không trả fileKey hoặc parsedKey.
- GET `/api/cvs/:id/versions/:versionId/parsed`: owner-only `{processingState,errorCode,document}`. Structured CV kèm normalizedText/evidence/warnings chỉ private; lỗi giữ document=null, không giả dữ liệu rỗng hay kinh nghiệm0.
- POST `/api/applications` thêm lựa chọn multipart `cvId,cvVersionId` thay cho `cv`; không nhận cả hai. Server xác minh owner/version rồi copy file riêng cho đơn; response thêm cvId/cvVersionId. Chỉnh/xóa CV không làm đổi CV trong đơn. Upload trực tiếp vẫn immutable, chưa tự thêm vào thư viện. DOCX luôn manual/unscored, không tạo pending PDF review.
- `/api/profile/cv` giữ tương thích, POST tạo thêm CV thay vì xóa file cũ; GET tải CV mặc định. Profile resume là con trỏ tương thích, không nguồn lịch sử phiên bản.

Metadata CV `{id,name,revision,currentVersionId,createdAt,updatedAt,isDefault,currentVersion}`; version `{id,cvId,number,fileName,uploadedAt,processingState,parserVersion,processingError,processingTaskId?}`. Local upload actual Pending/Processing/Completed/Failed, cloud compatibility vẫn synchronous. GET `/api/processing-tasks/:id` chỉ trả state/attempt count/timestamps/safe error/version; candidate phải sở hữu CV, HR phải thành viên đúng company với JD task. Không trả source key/hash, lease token/history/result.

## JD Draft và xác nhận

| Method/path | Contract | Invariant |
|---|---|---|
| GET `/api/admin/job-drafts` | JobDraft[] đang Draft của công ty HR có quyền | Không list chéo tenant |
| POST cùng path | JSON `{company,text}` hoặc multipart `company,jd` PDF/DOCX | Local: private Pending Draft + task; manual input có thể gửi bounded `manualFields`; cloud compatibility synchronous |
| GET `/api/admin/job-drafts/:id` | Draft + private parsed source/evidence nếu đã Completed, processing state thực | Biết ID không bỏ qua company membership |
| PATCH cùng path | `{revision,fields}` → Draft revision+1 | Incomplete được lưu; field whitelist/size; không đổi company; CAS409 |
| POST `/api/admin/job-drafts/:id/publish` | `{revision,confirmed:true}` →201 Job/200 replay | Validate full job/rubric/deadline; transaction create+seal; stale409 |

Local pending Draft không sửa/publish được (409). Worker Completed tăng revision và lưu suggestions; parser không tạo rubric/publish. HR manual save được whitelist ngay, source text có bound; suggestions sau đó không ghi đè fields đã nhập. Manual POST `/api/admin/jobs` nay bắt buộc confirmed:true, thiếu400 (breaking request validation đã cập nhật frontend). Không nhận draftId/jdDraftId ở endpoint manual; dùng exact-revision draft publish. Public projection không thêm source/confirmation/internal rubric. Private Job response thêm state/jdVersion. Legacy Published không có state vẫn đọc được; Draft chỉ riêng scope job-drafts, không xuất hiện `/api/jobs`/companies/recommendations hoặc nhận ứng tuyển.


## Hồ sơ, vòng đời tin và Administrator

- GET/PATCH `/api/profile/professional`: candidate sở hữu session; GET `{revision,profile}`, PATCH cùng shape với revision hiện tại. Fields skills/experience/education/certifications/projects/languages/preferences tùy chọn, mảng rỗng nghĩa chưa khai báo. Date tháng YYYY-MM, graduationYear1900–2099. Max40 skills/20 experience/20 education/30 certifications/20 projects/15 languages; JSON tối đa24.000 ký tự. Validation400/oversize413, stale/create race409. Không sửa PDF hoặc bật recommendation.
- PATCH `/api/admin/jobs/:id/lifecycle`: HR company scoped, `{state:'Closed'|'Archived',lifecycleVersion}`. Published→Closed; Closed/Expired→Archived; Expired→Closed. Không mở lại. Private Job thêm effectiveState/lifecycleVersion; ngày đăng không đổi, expiry derived theo VN. Closed/Archived không trong public jobs/companies và không nhận đơn. HR tiếp tục quản lý company/tin cũ.
- Application mới thêm `jobSnapshot` từ public JD. `/api/applications` trả snapshot chỉ owner; UI từ đơn dùng snapshot kể cả tin đã Archived. Legacy thiếu snapshot dùng tin hiện tại với thông báo rõ. Transaction kiểm tra job cả khi criteriaLocked để close/apply race không nhận đơn sau khi đóng.
- GET `/api/administrator/access`: administrator-only `{operationsRead,auditRead,cvRead}`. HR không có quyền; không kế thừa `/api/admin/*`.
- GET `/api/administrator/processing` và `/api/administrator/audit`: `?limit=1..100&cursor=...`, default25; trả `{items,cursor}`. Cursor bounded1500 chars, scope server cố định, GSI eventual; ordering theo adapter, không hứa newest-first/global counts. Tasks projection chỉ metadata/safe error, không nguồn CV/JD, object keys/lease/PII. Audit projection actor ID/action/resource/time/reason; không raw note.
- POST `/api/administrator/cv-versions/:id/file`: cần administrator permission `cv:read`, JSON `{reason:'support-request'|'security-investigation'}`; ghi audit access-intent trước đọc bytes. Audit không ghi được thì lỗi và không đọc file. PDF/DOCX attachment với MIME/extension đúng, no-store/nosniff/sandbox. Không có endpoint sửa/xóa audit/cấp role. Session/origin/throttle vẫn bắt buộc.

Bootstrap Administrator chỉ local qua JD_OPERATOR_EMAIL/PASSWORD, optional JD_OPERATOR_CV_READ=true khi tạo mới. Không nâng role/quyền account cũ. Không dùng credentials HR/AWS cho operator; không có demo admin login.

## Thông báo và trao đổi

Tất cả cần session/no-store, writes same-origin và rate limit. Không gửi email thật hoặc polling nền.

| Method/path | Contract | Quyền/giới hạn |
|---|---|---|
| GET `/api/notification-settings` | `{revision,statusNotifications}` | Candidate-only; default true, không recommendation |
| PATCH cùng path | cùng shape, revision hiện tại | CAS409; tắt chỉ ngừng thông báo mới |
| GET `/api/notifications?cursor=...` | `{items,nextCursor,unreadCount,retainedLimit:100}` | Chính candidate; page20, sequence giảm dần, cursor gắn account; ring100 gần nhất |
| POST `/api/notifications/:id/read` | `{}` → `{readAt}` | Idempotent/read chỉ của chính account, không xóa thông báo |
| GET `/api/applications/:id/messages?cursor=...` | `{items,messageCount,lastReadSequence,nextCursor}` | Candidate sở hữu đơn/HR có quyền job/company hiện tại; administrator403, chéo tenant404 |
| POST cùng path | `{body,requestId:UUIDv4}` →201 message/200 replay | Text1–2000 ký tự/8000bytes, max1000/đơn,30 writes/account/15phút; duplicate khác body409 |
| POST `/api/applications/:id/read` | `{throughSequence}` → `{lastReadSequence}` | Mốc0..messageCount, chỉ tăng, riêng từng account; GET không mark read |

Notification items chỉ id/sequence/applicationId/jobId/title/status/createdAt/readAt. ATS transition+inbox+settings guard atomic; no-op/replay không tạo thêm. Notification ring không phải lịch sử ATS vĩnh viễn. Messages giữ authorId/name/role/body/time/sequence; plain text, không HTML/attachment/địa chỉ email/CV key tự thêm. Chunk20: newest chunk trước, trong chunk thứ tự sequence tăng; cursor previous boundary scoped và max600chars. UI mở details mới load, “Làm mới” tải chunk mới nhất; không websocket/live push hoặc delivery/read-by-other receipt. HR write guard company/job snapshot bảo vệ race thu hồi quyền.

## Public jobs cursor local

- GET `/api/jobs` vẫn array, không được gọi từ cursor API để giả lập bound.
- GET `/api/jobs/mode`: `{mode:'cursor'|'legacy',numberedPages:boolean}`; local cursor kèm capability phân trang số, AWS hiện legacy. Client legacy tải array như trước; adapter cursor không hỗ trợ số trang giữ luồng cursor.
- GET `/api/jobs/search`: query `q<=160,position<=180,location<=180,experience<=100,take=1..10,cursor<=1400`. Duplicated filters/take hoặc malformed/mismatched cursor400. `{items,nextCursor,evaluated,evaluationLimit:50,order:'publishedAt-desc,id-desc',snapshot:false}`. Read window51rows, đánh giá tối đa50; sparse page có thể0items và cursor, không có exact total. Case-insensitive/không dấu search, exact filters như cũ; invalid/missing date cuối. Cursor public, không chữ ký và không dùng authorization.
- GET `/api/jobs/facets`: `{options:{position,location,experience},truncated:{...},optionLimit:200}` qua3local expression indexes; không fetch toàn JD. Chưa exhaustive khi truncated, UI hướng dùng search.
- GET `/api/jobs/:id`: primary read public projection/no-store, Published/legacy only; Closed/Archived/missing404. Expired vẫn xem được, apply bị eligibility chặn. Application snapshot là nguồn lịch sử khi từ đơn đã nộp.

Search/facets503 trên adapter AWS chưa hỗ trợ, mode gate giữ legacy. Không hứa date ordering với GSI hash-only hiện tại. CompanyProvider/directory/detail vẫn legacy unbounded; task này chưa giải quyết tổng thể chi phí mọi request. [mô hình dữ liệu](DATA_MODEL.md).

## Tổng trang local và hồ sơ ứng viên cho HR

- GET `/api/jobs/search?page=N&take=5|10`: cùng filter/public projection/order với cursor; `page` từ1 đến999999, không được trộn hoặc lặp cursor/page/filter. Trả `{items,total,page,totalPages,order,snapshot:false}`. SQLite COUNT và LIMIT/OFFSET trong cùng read transaction, clamp trang vượt giới hạn về trang cuối; rỗng trả total0/page1/totalPages1. Bỏ TTL-expired/Closed/Archived, Expired vẫn xem JD như trước. Filter mới trở về trang1. Request này có thể đánh giá nhiều rows để đếm/tới deep offset; **không thuộc cam kết evaluationLimit50 của cursor**. Adapter không có jobPage trả503. Không thêm DynamoDB Scan/index/count giả.
- GET `/api/admin/applications/:id/profile`: recruiter session và `ownedApplication` hiện tại; guest401, candidate/administrator403, HR khác hoặc đơn không tồn tại404. Trả `{candidateName,profile,application:{id,jobId,fileName,submittedAt}}`, no-store. `profile` chỉ skills/experience/education/certifications/projects/languages/preferences đã allowlist, bản hiện tại do ứng viên tự khai; thiếu profile trả các mảng rỗng. `candidateName` giữ tên trong đơn lúc nộp. Không account email/phone/settings, thư viện/default CV, revision nội bộ, fileKey, rubric/note. Không endpoint ghi cho HR; GET owner `/api/profile/professional` và PATCH CAS giữ nguyên.
- HR tải CV qua GET `/api/admin/applications/:id/cv` hiện có, authorize lại; file đã nộp được pin bất biến, không dùng CV mặc định hiện tại. Thu hồi membership chặn lần GET sau; không thể thu hồi bản tải xuống trước đó.
- UI `#ho-so-ca-nhan` mặc định xem, nút Chỉnh sửa thông tin mở quản lý riêng; `#hr/ho-so/:applicationId` chỉ xem. Các mục lưu độc lập; quay lại xem bỏ phần chưa lưu, không rollback các thao tác đã lưu.

Không thay stored schema, migration, IAM, dependency hoặc hạ tầng. [kiến trúc](SYSTEM_ARCHITECTURE.md), bằng chứng lịch sử đã lưu ngoài repo.
