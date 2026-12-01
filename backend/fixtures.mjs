import { withSampleJobDates } from './sample-job-dates.mjs'

export const starterJobs = withSampleJobDates([
  {
    id: 'backend-developer', title: 'Backend Developer', company: 'Mạch số Studio', department: 'Engineering',
    location: 'TP. Hồ Chí Minh', workMode: 'Hybrid', employmentType: 'Toàn thời gian',
    overtime: 'Theo tiến độ dự án', salary: '25–38 triệu/tháng',
    experience: '2+ năm',
    schedule: { days: 'Thứ 2 – Thứ 6', start: '09:00', end: '18:00' },
    address: 'Tầng 8, Tòa nhà Sông Xanh, 128 Nguyễn Văn Linh, Quận 7, TP. Hồ Chí Minh',
    summary: 'Bạn sẽ cùng đội Engineering xây dựng nền tảng dịch vụ ổn định, dễ mở rộng cho các sản phẩm số của Mạch số Studio. Vai trò này phù hợp với người thích giải quyết bài toán hệ thống và nhìn thấy tác động trực tiếp từ phần code của mình.',
    responsibilities: [
      'Thiết kế, xây dựng và bảo trì các API Python/FastAPI phục vụ web và ứng dụng di động.',
      'Phối hợp với Product, Frontend và Data để biến yêu cầu sản phẩm thành dịch vụ có thể vận hành ổn định.',
      'Tối ưu truy vấn PostgreSQL, theo dõi lỗi trên môi trường chạy thật và tham gia cải thiện độ tin cậy của hệ thống.',
    ],
    requirements: [
      'Có kinh nghiệm thực tế với Python và một framework web như FastAPI hoặc Django.',
      'Nắm vững thiết kế REST API, PostgreSQL, Git và quy trình review code.',
      'Biết sử dụng Docker và có thói quen viết test cho các phần logic quan trọng.',
      'Có khả năng đọc tài liệu kỹ thuật và trao đổi rõ ràng với các thành viên khác trong nhóm.',
    ],
    benefits: [
      'Tham gia đầy đủ bảo hiểm theo quy định và khám sức khỏe định kỳ.',
      'Cấp máy tính và ngân sách học tập hằng năm theo nhu cầu công việc.',
      'Mô hình hybrid linh hoạt, đội ngũ nhỏ gọn và quy trình ra quyết định minh bạch.',
    ],
    criteria: [
      { id: 'python', label: 'Python', weight: 25, required: true },
      { id: 'rest', label: 'REST API', weight: 20, required: true },
      { id: 'pgsql', label: 'PostgreSQL', weight: 20, required: true },
      { id: 'docker', label: 'Docker', weight: 15, required: true },
      { id: 'lambda', label: 'AWS Lambda', weight: 10, required: false },
      { id: 'git', label: 'Git', weight: 10, required: false },
    ],
  },
  {
    id: 'product-designer', title: 'Product Designer', company: 'Nếp Design', department: 'Product & Design',
    location: 'Hà Nội', workMode: 'Từ xa', employmentType: 'Toàn thời gian',
    overtime: 'Không yêu cầu', salary: '22–34 triệu/tháng',
    experience: '2–4 năm',
    schedule: { days: 'Thứ 2 – Thứ 6', start: '09:30', end: '18:30' },
    address: 'Tầng 5, Nhà Gạch Mộc, 42 Trần Quốc Toản, Hoàn Kiếm, Hà Nội (gặp mặt theo lịch)',
    summary: 'Bạn sẽ phụ trách biến những vấn đề còn bỏ ngỏ của người dùng thành trải nghiệm rõ ràng, dễ dùng và có thể phát triển lâu dài. Bạn làm việc cùng Product và Engineering từ lúc khám phá vấn đề đến khi sản phẩm được ra mắt và đo lường.',
    responsibilities: [
      'Thực hiện phỏng vấn, phân tích phản hồi và tổng hợp insight để xác định đúng vấn đề cần giải quyết.',
      'Thiết kế user flow, wireframe, prototype và giao diện chi tiết trên Figma cho web và mobile.',
      'Phối hợp với kỹ thuật trong quá trình triển khai, kiểm tra chất lượng giao diện và cập nhật design system.',
    ],
    requirements: [
      'Có portfolio thể hiện tư duy giải quyết vấn đề, quy trình thiết kế và kết quả sau triển khai.',
      'Sử dụng tốt Figma, prototyping và các phương pháp user research cơ bản.',
      'Biết trình bày quyết định thiết kế bằng lập luận rõ ràng, dựa trên nhu cầu người dùng và mục tiêu sản phẩm.',
      'Chủ động, cởi mở với phản hồi và phối hợp tốt trong môi trường làm việc từ xa.',
    ],
    benefits: [
      'Làm việc từ xa với ngân sách hỗ trợ góc làm việc và thiết bị cần thiết.',
      'Ngân sách sách, khóa học và hội thảo để phát triển chuyên môn thiết kế.',
      'Được tham gia trọn vẹn vào các quyết định sản phẩm, từ nghiên cứu đến đo lường sau ra mắt.',
    ],
    criteria: [
      { id: 'figma', label: 'Figma', weight: 25, required: true },
      { id: 'research', label: 'User research', weight: 25, required: true },
      { id: 'prototype', label: 'Prototyping', weight: 25, required: true },
      { id: 'system', label: 'Design system', weight: 25, required: false },
    ],
  },
])
