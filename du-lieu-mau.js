// Dữ liệu mẫu cho chế độ chạy thử trên máy. Không phải công việc thật của phòng.
(function () {
  const day = (offset) => {
    const d = new Date();
    d.setDate(d.getDate() + offset);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  };
  // [tiêu đề, khía cạnh, người phụ trách, trạng thái, ưu tiên, tiến độ, hạn tính từ hôm nay]
  const rows = [
    ['Ví dụ: việc đã quá hạn', 'safety', 'm1', 'in_progress', 'high', 40, -5],
    ['Ví dụ: việc sắp đến hạn', 'quality', 'm2', 'in_progress', 'medium', 60, 3],
    ['Ví dụ: việc đang tạm dừng', 'security', 'm3', 'review', 'low', 20, 12],
    ['Ví dụ: việc đã xong', 'others', 'm1', 'done', 'medium', 100, -20],
    ['Ví dụ: việc bị trễ, ưu tiên khẩn cấp', 'quality', 'm2', 'todo', 'urgent', 10, -2],
    ['Ví dụ: việc chưa có người phụ trách', 'safety', '', 'in_progress', 'medium', 0, 30],
    ['Ví dụ: một việc có tiêu đề rất dài để xem giao diện xuống dòng như thế nào trong bảng, trên thẻ Kanban và trên điện thoại', 'security', 'm3', 'in_progress', 'high', 50, 6]
  ];
  window.DU_LIEU_MAU = {
    version: 3,
    datasetId: 'mau',
    aspects: [
      { id: 'safety', name: 'Safety', color: '#c26d00' },
      { id: 'quality', name: 'Quality', color: '#0f6cbd' },
      { id: 'security', name: 'Security', color: '#be3a52' },
      { id: 'others', name: 'Others', color: '#64748b' }
    ],
    members: [
      { id: 'm1', name: 'Thành viên A', email: 'a@example.com', role: 'Mẫu', color: '#0f6cbd' },
      { id: 'm2', name: 'Thành viên B', email: 'b@example.com', role: 'Mẫu', color: '#107c41' },
      { id: 'm3', name: 'Thành viên C', email: 'c@example.com', role: 'Mẫu', color: '#7c5cbf' }
    ],
    tasks: rows.map(([title, aspectId, assigneeId, status, priority, progress, due], i) => ({
      id: `SSQA-${String(i + 1).padStart(3, '0')}`, title, description: 'Nội dung mẫu', notes: '', aspectId, assigneeId,
      collaborators: '', status, priority, createdDate: day(-30), startDate: day(-30), dueDate: day(due), progress, comments: []
    })),
    reminderHistory: [],
    emailConfig: { soonDays: 7, cc: '', subject: 'Nhắc việc (mẫu)', intro: 'Nội dung mẫu' }
  };
})();
