# Rubric và gợi ý việc làm

## Thuật toán đang có

| Mục đích | Source | Hành vi |
|---|---|---|
| Đánh giá rubric nội bộ HR | backend/matching/score.mjs, backend/matching/rubric.mjs | Tìm bằng chứng theo tiêu chí; cộng weighted evidence ở backend; pending/manual/invalid/version mismatch không có điểm hợp lệ |
| Gợi ý việc làm cho ứng viên | API recommendation và CV extraction | Opt-in, CV mặc định, token overlap với JD công khai, tối đa8kết quả; loại tin không còn nhận đơn; không dùng rubric HR |
| Tìm việc | backend/jobs/search.mjs và frontend catalogue | Keyword/filter/paging, không có scoring ML |

Gợi ý mặc định tắt. Dữ liệu thiếu không đồng nghĩa ứng viên không có năng lực. Điểm không phải Accuracy hoặc căn cứ tự động tuyển/loại; HR kiểm tra bằng chứng và quyết định. Không dùng tuổi, giới tính, tôn giáo, ảnh hoặc thuộc tính cá nhân không liên quan để tính điểm.

## Hướng phát triển chưa triển khai

Engine V2 gồm required skills/experience/preferred skills/location-work mode, versioned results/report/ranking còn là đề xuất. Bộ trọng số50/25/15/10 chưa được tối ưu thực nghiệm và không phải điểm runtime hiện tại. Alias/evidence, unknown/N/A, CV/JD/config versions và privacy cần chốt trước khi thay engine.

TF-IDF optional; embeddings/semantic/LLM/model training/OCR không thuộc chức năng hiện có. Chưa có dataset relevance được gán nhãn độc lập hoặc benchmark Accuracy/P@K/NDCG để công bố.

Đổi thuật toán/schema cần bộ dữ liệu tổng hợp có nguồn, kiểm tra deterministic/bounds/unknown/privacy, so sánh cùng config/version và migration/rollback được duyệt. Candidate report tương lai chỉ dùng JD công khai, không lấy private HR report rồi lọc vài field.
