# Chạy kiểm tra giao diện và chụp ảnh

Script [browser-qa.mjs](browser-qa.mjs) dùng Playwright với Chrome đã cài để thao tác trên giao diện thật, kiểm tra kết quả qua API và ghi [ảnh cùng manifest](report/screenshots/README.md). Script tạo một buyer QA và hai sản phẩm mới ở seller demo, đặt hai đơn, hủy đơn shop thứ hai, giao đơn shop thứ nhất; fixture được giữ để đối chiếu. Các trang admin chỉ được đọc.

Cần backend QA đã chạy ở `http://localhost:4001/api`, database riêng có seed, Chrome cài sẵn. Script chỉ nhận URL loopback `localhost` hoặc `127.0.0.1`. Không dùng database đang làm việc hàng ngày cho lượt chạy có fixture này.

Trong PowerShell tại thư mục gốc repo, cài công cụ vào TEMP; lệnh này không sửa dependency hoặc lockfile của dự án:

```powershell
$qaToolDir = Join-Path $env:TEMP 'bkmart-browser-qa'
npm install --prefix $qaToolDir --no-save --no-package-lock playwright-core
$env:PLAYWRIGHT_CORE_PATH = Join-Path $qaToolDir 'node_modules/playwright-core/index.mjs'
```

Mở một terminal cho Vite:

```powershell
$env:API_PROXY_TARGET = 'http://localhost:4001'
npm run dev -w frontend -- --host 127.0.0.1 --port 5174 --strictPort
```

Trong terminal đã đặt `PLAYWRIGHT_CORE_PATH`, chạy:

```powershell
$env:QA_UI_URL = 'http://localhost:5174'
$env:QA_API_URL = 'http://localhost:4001/api'
node docs/browser-qa.mjs
```

`QA_BROWSER_PATH` có thể chỉ tới Chrome/Edge khác. Script dùng tài khoản demo đã seed; có thể truyền mật khẩu demo qua `QA_DEMO_PASSWORD`. Không ghi token/mật khẩu vào manifest hoặc log.

Các bước kiểm tra chính:

1. Đăng nhập bằng form, thêm sản phẩm từ trang chi tiết, giỏ hai shop và badge 3 món.
2. Kiểm tra cart/checkout ở desktop và 390px, không có tràn ngang.
3. Giảm tồn kho shop thứ hai về 0 sau khi mở checkout. Checkout phải trả 409, không tạo đơn cho buyer, kho shop đầu không đổi. Phục hồi stock của chính sản phẩm QA.
4. Checkout lại thành công, tạo hai đơn, giỏ về 0 món.
5. Mở chi tiết; hủy đơn shop thứ hai bằng modal và đối chiếu kho đã hoàn.
6. Seller chuyển lần lượt CONFIRMED → SHIPPING → DELIVERED; đối chiếu COD PAID.
7. Kiểm tra lọc trạng thái, lọc từ/đến cùng ngày, và liên kết đánh giá dành cho đơn đã giao.
8. Chụp các trang hiện có của buyer/seller/admin. Không gọi POST backup hoặc thực hiện restore.
9. Xuất trình xem HTML nguyên văn từ log atomicity Oracle/Mongo rồi chụp ảnh; không dựng giao diện terminal.

Khi Chromium trên host Windows báo `ERR_NETWORK_ACCESS_DENIED` dù Node vẫn gọi được local server, có thể đặt `$env:QA_HTTP_BRIDGE = '1'`. Chế độ này dùng Playwright route để chuyển tiếp đúng request tới Vite/API qua Node HTTP và trả đúng body/status/header thực tế, không dùng response giả. Manifest ghi rõ chế độ. Không tắt bảo mật trình duyệt.

Script hỗ trợ tiếp tục fixture đã có sau lỗi của bộ chụp:

- `QA_RESUME=1`: tiếp tục fixture còn mới, chưa có checkout và chưa có bước kiểm tra thành công.
- `QA_CONTINUE_ORDERS=1`: dùng các đơn đã ghi trong `qa-results.json`, không checkout lần nữa; chỉ hủy/chuyển trạng thái nếu còn đúng trạng thái nguồn.
- `QA_ADMIN_ONLY=1` cùng `QA_CONTINUE_ORDERS=1`: chỉ chụp các trang admin còn thiếu và trình xem log.

Các biến tiếp tục chỉ nên dùng để hoàn thành cùng lượt fixture đang ghi trong manifest. Xóa các biến đó khỏi session trước khi chạy một lượt QA mới. `qa-results.json` báo `status: passed` khi các bước hoàn tất, cùng các kiểm tra và ID đối chiếu. Ảnh liên quan URL ngoài có thể thiếu thumbnail nếu mạng ngoài không tải được.

Lượt bằng chứng ngày 13/11/2026 đã hoàn tất với 21 ảnh; browser/context và Vite thuộc lượt kiểm tra đã được dừng. Không cài thêm browser hoặc package vào dự án. Tài liệu công cụ: [Playwright launch](https://playwright.dev/docs/api/class-browsertype#browser-type-launch), [Playwright screenshots](https://playwright.dev/docs/screenshots).
