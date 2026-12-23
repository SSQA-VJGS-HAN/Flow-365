// Cấu hình Firebase của phòng. Để null thì web dùng thư mục OneDrive đồng bộ trên máy.
// Các giá trị này không phải mật khẩu; quyền truy cập do Firestore Rules kiểm soát.
const FIREBASE_CONFIG = {
  apiKey: 'AIzaSyCU1vaqasbjBYYMs9yAaQJvBoudI4pUzK4',
  authDomain: 'ssqa-flow-365.firebaseapp.com',
  projectId: 'ssqa-flow-365',
  storageBucket: 'ssqa-flow-365.firebasestorage.app',
  messagingSenderId: '885367787812',
  appId: '1:885367787812:web:dbfb5ee3765c552a6263b1'
};

// Chỉ web mở từ địa chỉ này mới dùng dữ liệu thật. Mở ở nơi khác (trên máy, bản sao) thì chạy thử với dữ liệu mẫu.
const LIVE_HOST = 'ssqa-vjgs-han.github.io';
