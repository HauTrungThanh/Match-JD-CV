# Giao diện và CSS tokens

## Nguồn hiện hành

frontend/src/styles/tokens.css quản lý palette/font; frontend/src/styles chia theo feature. Giữ React/TypeScript/CSS, navigation và phong cách xanh hiện có.

| Vai trò | Sáng | Tối |
|---|---|---|
| Canvas | #eef1ed | #121b17 |
| Paper | #ffffff | #1c2922 |
| Ink | #192a23 | #e1ebe4 |
| Quiet | #4a6255 | #b1c4b7 |
| Accent | #176448 | #83cba9 |

Font heading Bricolage Grotesque, body Source Sans3 và system fallback. Dùng --on-accent cho chữ trên nút, không đảo màu ảnh/logo bằng filter.

## Component và trạng thái

Tái dùng TopBar, CompanyLogo, ResponsivePhoto, JobCard, pagination, ApplicationStatusStepper và các lớp panel/form/button. CSS Grid/Flex, min-width:0, wrap và breakpoint hiện có; tránh fixed width gây tràn. Label, focus-visible, keyboard, disabled/loading/error/empty và reduced-motion phải được bảo toàn.

Nút đổi theme trong TopBar có label tiếng Việt/aria-pressed. frontend/public/theme.js khôi phục light/dark từ jdmatch-theme trước CSS, fallback prefers-color-scheme khi mở trang; storage bị chặn vẫn đổi trong trang hiện tại. Script cùng origin/no-cache, không nới CSP. Lựa chọn thuộc trình duyệt, chưa đồng bộ account hoặc live OS/tab.

Hồ sơ mặc định xem, form chỉnh sửa riêng; CV library và opt-in không ghi bản nháp thông tin. Bản sửa R56 local chỉ hiện Việc làm gợi ý khi xem, đặt trước CV library. HR chỉ nhận projection nghề nghiệp theo đơn; CV đã nộp xem ở phần quản lý ứng viên của tin.

Thông báo tuyển dụng nằm sau tiêu đề hồ sơ và trước nội dung hai cột. Trạng thái local/cloud ở [PROGRESS](PROGRESS.md); không suy ra UI đã được kiểm tra mọi thiết bị từ build thành công.
