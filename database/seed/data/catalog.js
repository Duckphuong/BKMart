// Danh mục 2 cấp và "khuôn" sinh sản phẩm cho từng danh mục lá.
// attrs(f): sinh thuộc tính riêng của ngành hàng -> lưu ở Mongo.product_details.attributes
// options: nếu có -> sinh variants (size/màu/dung lượng ...)

const SIZES = ["S", "M", "L", "XL", "XXL"];
const COLORS = ["Đen", "Trắng", "Xám", "Xanh navy", "Be", "Hồng", "Đỏ đô"];
const ORIGINS = ["Việt Nam", "Trung Quốc", "Hàn Quốc", "Nhật Bản", "Thái Lan", "Mỹ"];

const pick = (f, arr) => f.helpers.arrayElement(arr);

export const CATALOG = [
  {
    name: "Thời trang nam", slug: "thoi-trang-nam",
    children: [
      { name: "Áo thun nam", slug: "ao-thun-nam", nouns: ["Áo thun", "Áo phông", "Áo polo"],
        brands: ["Coolmate", "Routine", "Yody", "Owen", "Local Brand"], price: [89000, 450000],
        adjectives: ["cổ tròn", "form rộng", "basic", "cotton 100%", "oversize", "thể thao"],
        options: { size: SIZES, color: COLORS },
        attrs: (f) => ({ material: pick(f, ["Cotton", "Cotton co giãn", "Polyester", "Cá sấu"]), fit: pick(f, ["Regular", "Slim", "Oversize"]), origin: pick(f, ORIGINS) }) },
      { name: "Áo sơ mi nam", slug: "ao-so-mi-nam", nouns: ["Áo sơ mi", "Sơ mi"],
        brands: ["Việt Tiến", "An Phước", "Owen", "Routine"], price: [159000, 750000],
        adjectives: ["dài tay", "ngắn tay", "công sở", "kẻ sọc", "chống nhăn"],
        options: { size: SIZES, color: ["Trắng", "Xanh nhạt", "Đen", "Kẻ caro"] },
        attrs: (f) => ({ material: pick(f, ["Cotton", "Lụa", "Kate", "Bamboo"]), sleeve: pick(f, ["Dài tay", "Ngắn tay"]), origin: pick(f, ORIGINS) }) },
      { name: "Quần jean nam", slug: "quan-jean-nam", nouns: ["Quần jean", "Quần bò"],
        brands: ["Levi's", "Routine", "Yody", "Aristino"], price: [199000, 1200000],
        adjectives: ["ống suông", "slim fit", "rách gối", "co giãn", "wash bạc"],
        options: { size: ["28", "29", "30", "31", "32", "34"], color: ["Xanh đậm", "Xanh nhạt", "Đen"] },
        attrs: (f) => ({ material: "Denim", stretch: f.datatype.boolean(), origin: pick(f, ORIGINS) }) },
    ],
  },
  {
    name: "Thời trang nữ", slug: "thoi-trang-nu",
    children: [
      { name: "Váy đầm", slug: "vay-dam", nouns: ["Váy", "Đầm", "Chân váy"],
        brands: ["Ivy Moda", "Elise", "Canifa", "Local Brand"], price: [149000, 990000],
        adjectives: ["hoa nhí", "dáng xòe", "công sở", "dự tiệc", "babydoll", "maxi đi biển"],
        options: { size: ["S", "M", "L"], color: COLORS },
        attrs: (f) => ({ material: pick(f, ["Voan", "Lụa", "Đũi", "Cotton"]), length: pick(f, ["Ngắn", "Midi", "Maxi"]), origin: pick(f, ORIGINS) }) },
      { name: "Áo kiểu nữ", slug: "ao-kieu-nu", nouns: ["Áo kiểu", "Áo croptop", "Áo blouse"],
        brands: ["Ivy Moda", "Canifa", "Elise", "Local Brand"], price: [99000, 590000],
        adjectives: ["tay bồng", "cổ vuông", "trễ vai", "thắt nơ", "dáng ôm"],
        options: { size: ["S", "M", "L"], color: COLORS },
        attrs: (f) => ({ material: pick(f, ["Voan", "Lụa", "Thun gân"]), origin: pick(f, ORIGINS) }) },
    ],
  },
  {
    name: "Điện thoại & Phụ kiện", slug: "dien-thoai-phu-kien",
    children: [
      { name: "Điện thoại", slug: "dien-thoai", nouns: ["Điện thoại"],
        brands: ["Samsung Galaxy", "iPhone", "Xiaomi Redmi", "OPPO", "vivo"], price: [2490000, 34990000],
        adjectives: ["chính hãng", "bản quốc tế", "mới 100%", "5G"],
        options: { storage: ["128GB", "256GB", "512GB"], color: ["Đen", "Trắng", "Xanh", "Tím"] },
        attrs: (f) => ({ screen: `${pick(f, ["6.1", "6.5", "6.7", "6.8"])} inch`, ram: pick(f, ["6GB", "8GB", "12GB"]), battery: `${f.number.int({ min: 40, max: 60 }) * 100} mAh`, os: pick(f, ["Android 15", "iOS 19"]), warrantyMonths: 12 }) },
      { name: "Ốp lưng", slug: "op-lung", nouns: ["Ốp lưng", "Ốp điện thoại"],
        brands: ["Spigen", "UAG", "Baseus", "No brand"], price: [29000, 450000],
        adjectives: ["trong suốt", "chống sốc", "silicon", "da cao cấp", "MagSafe"],
        options: { model: ["iPhone 16", "iPhone 17 Pro", "Galaxy S25", "Redmi Note 14"] },
        attrs: (f) => ({ material: pick(f, ["TPU", "Silicon", "Da PU", "Nhựa cứng"]), origin: pick(f, ORIGINS) }) },
      { name: "Tai nghe", slug: "tai-nghe", nouns: ["Tai nghe bluetooth", "Tai nghe chụp tai", "Tai nghe nhét tai"],
        brands: ["Sony", "JBL", "Soundpeats", "Baseus", "Apple AirPods"], price: [149000, 7990000],
        adjectives: ["chống ồn ANC", "true wireless", "gaming", "pin trâu"],
        attrs: (f) => ({ connection: pick(f, ["Bluetooth 5.3", "Bluetooth 5.4", "Có dây 3.5mm"]), batteryHours: f.number.int({ min: 5, max: 60 }), anc: f.datatype.boolean(), warrantyMonths: pick(f, [6, 12]) }) },
    ],
  },
  {
    name: "Máy tính & Laptop", slug: "may-tinh-laptop",
    children: [
      { name: "Laptop", slug: "laptop", nouns: ["Laptop"],
        brands: ["Dell Inspiron", "ASUS Vivobook", "Lenovo IdeaPad", "HP Pavilion", "MacBook Air", "Acer Nitro"], price: [8990000, 45990000],
        adjectives: ["văn phòng", "gaming", "mỏng nhẹ", "sinh viên", "đồ họa"],
        attrs: (f) => ({ cpu: pick(f, ["Intel Core i5-1335U", "Intel Core i7-13620H", "AMD Ryzen 5 7535HS", "AMD Ryzen 7 8845HS", "Apple M4"]), ram: pick(f, ["8GB", "16GB", "32GB"]), ssd: pick(f, ["256GB", "512GB", "1TB"]), screen: `${pick(f, ["13.3", "14", "15.6", "16"])} inch`, gpu: pick(f, ["Onboard", "RTX 4050", "RTX 4060"]), weightKg: f.number.float({ min: 1.1, max: 2.6, fractionDigits: 1 }), warrantyMonths: pick(f, [12, 24]) }) },
      { name: "Chuột máy tính", slug: "chuot", nouns: ["Chuột không dây", "Chuột gaming", "Chuột"],
        brands: ["Logitech", "Razer", "Fuhlen", "DareU"], price: [79000, 2490000],
        adjectives: ["silent", "RGB", "công thái học", "sạc pin"],
        attrs: (f) => ({ dpi: pick(f, [1600, 3200, 8000, 16000, 26000]), connection: pick(f, ["USB receiver", "Bluetooth", "Có dây"]), weightGram: f.number.int({ min: 55, max: 130 }) }) },
      { name: "Bàn phím", slug: "ban-phim", nouns: ["Bàn phím cơ", "Bàn phím không dây"],
        brands: ["Akko", "Keychron", "Logitech", "E-Dra", "DareU"], price: [249000, 3990000],
        adjectives: ["hotswap", "layout 75%", "TKL", "full size", "RGB"],
        options: { switch: ["Red", "Blue", "Brown"] },
        attrs: (f) => ({ layout: pick(f, ["60%", "75%", "TKL", "Fullsize"]), hotswap: f.datatype.boolean(), connection: pick(f, ["Có dây", "3 mode", "Bluetooth"]) }) },
    ],
  },
  {
    name: "Nhà cửa & Đời sống", slug: "nha-cua-doi-song",
    children: [
      { name: "Đồ dùng nhà bếp", slug: "do-dung-nha-bep", nouns: ["Nồi chiên không dầu", "Chảo chống dính", "Bộ nồi inox", "Máy xay sinh tố"],
        brands: ["Lock&Lock", "Sunhouse", "Philips", "Elmich", "Kangaroo"], price: [99000, 4590000],
        adjectives: ["dung tích lớn", "chính hãng", "đáy từ", "cao cấp"],
        attrs: (f) => ({ capacity: pick(f, ["1.5L", "3.5L", "5L", "6.5L"]), powerW: pick(f, [0, 800, 1500, 1800]), material: pick(f, ["Inox 304", "Nhôm", "Nhựa PP"]), warrantyMonths: pick(f, [6, 12, 24]) }) },
      { name: "Đèn trang trí", slug: "den-trang-tri", nouns: ["Đèn ngủ", "Đèn bàn học", "Đèn LED dây"],
        brands: ["Rạng Đông", "Xiaomi", "No brand"], price: [49000, 890000],
        adjectives: ["chống cận", "cảm ứng", "đổi màu", "sạc USB"],
        attrs: (f) => ({ powerW: f.number.int({ min: 3, max: 24 }), colorTemp: pick(f, ["3000K", "4000K", "6500K", "RGB"]) }) },
    ],
  },
  {
    name: "Sắc đẹp", slug: "sac-dep",
    children: [
      { name: "Son môi", slug: "son-moi", nouns: ["Son kem", "Son thỏi", "Son tint"],
        brands: ["3CE", "Romand", "MAC", "Black Rouge", "Maybelline"], price: [99000, 850000],
        adjectives: ["lì", "bóng", "lâu trôi", "dưỡng ẩm"],
        options: { shade: ["#01 Đỏ cam", "#02 Đỏ gạch", "#03 Hồng đất", "#04 Nude"] },
        attrs: (f) => ({ volume: pick(f, ["3.5g", "4g", "5.5g"]), finish: pick(f, ["Matte", "Glossy", "Velvet"]), origin: pick(f, ["Hàn Quốc", "Mỹ", "Pháp"]), expiryMonths: 36 }) },
      { name: "Chăm sóc da", slug: "cham-soc-da", nouns: ["Kem chống nắng", "Sữa rửa mặt", "Serum", "Toner"],
        brands: ["La Roche-Posay", "Cocoon", "Cerave", "Some By Mi", "Anessa"], price: [89000, 1290000],
        adjectives: ["cho da dầu mụn", "dịu nhẹ", "SPF50+", "cấp ẩm", "thuần chay"],
        attrs: (f) => ({ volume: pick(f, ["30ml", "50ml", "100ml", "200ml"]), skinType: pick(f, ["Da dầu", "Da khô", "Mọi loại da", "Da nhạy cảm"]), origin: pick(f, ["Việt Nam", "Pháp", "Hàn Quốc", "Nhật Bản"]), expiryMonths: pick(f, [24, 36]) }) },
    ],
  },
  {
    name: "Sách", slug: "sach",
    children: [
      { name: "Sách kỹ năng", slug: "sach-ky-nang", nouns: ["Sách"],
        brands: ["Nhã Nam", "Alpha Books", "First News", "NXB Trẻ"], price: [59000, 299000],
        adjectives: ["Đắc Nhân Tâm", "Atomic Habits", "Tư duy nhanh và chậm", "Nhà giả kim", "Đời ngắn đừng ngủ dài"],
        attrs: (f) => ({ author: f.person.fullName(), pages: f.number.int({ min: 150, max: 600 }), cover: pick(f, ["Bìa mềm", "Bìa cứng"]), year: f.number.int({ min: 2015, max: 2026 }) }) },
      { name: "Giáo trình", slug: "giao-trinh", nouns: ["Giáo trình"],
        brands: ["NXB ĐHQG TP.HCM", "NXB Giáo dục", "NXB Bách Khoa"], price: [45000, 250000],
        adjectives: ["Hệ cơ sở dữ liệu", "Cấu trúc dữ liệu và giải thuật", "Giải tích 1", "Mạng máy tính", "Hệ điều hành"],
        attrs: (f) => ({ author: f.person.fullName(), pages: f.number.int({ min: 200, max: 700 }), edition: f.number.int({ min: 1, max: 5 }), year: f.number.int({ min: 2015, max: 2026 }) }) },
    ],
  },
  {
    name: "Thể thao & Dã ngoại", slug: "the-thao-da-ngoai",
    children: [
      { name: "Giày thể thao", slug: "giay-the-thao", nouns: ["Giày chạy bộ", "Giày sneaker", "Giày đá bóng"],
        brands: ["Nike", "Adidas", "Biti's Hunter", "Asics", "Mizuno"], price: [299000, 3990000],
        adjectives: ["siêu nhẹ", "êm chân", "chính hãng", "đế cao su"],
        options: { size: ["38", "39", "40", "41", "42", "43"], color: ["Đen", "Trắng", "Xám"] },
        attrs: (f) => ({ material: pick(f, ["Vải lưới", "Da tổng hợp", "Knit"]), sole: pick(f, ["Cao su", "EVA", "Boost"]), origin: pick(f, ORIGINS) }) },
      { name: "Dụng cụ tập luyện", slug: "dung-cu-tap", nouns: ["Thảm yoga", "Tạ tay", "Dây kháng lực", "Bình nước thể thao"],
        brands: ["Decathlon", "Adidas", "No brand"], price: [39000, 1490000],
        adjectives: ["chống trượt", "cao cấp", "bộ 5 món", "dày 8mm"],
        attrs: (f) => ({ material: pick(f, ["TPE", "Cao su", "Thép phủ nhựa", "Nhựa Tritan"]), weightKg: f.number.float({ min: 0.2, max: 10, fractionDigits: 1 }) }) },
    ],
  },
];

export const REVIEW_COMMENTS = {
  5: ["Hàng đẹp, đúng mô tả, giao nhanh. Sẽ ủng hộ shop tiếp!", "Chất lượng tuyệt vời so với giá tiền.", "Đóng gói cẩn thận, shop tư vấn nhiệt tình.", "Mua lần thứ 2 rồi, vẫn rất hài lòng.", "10 điểm không có nhưng!"],
  4: ["Hàng ổn, giao hơi chậm một chút.", "Sản phẩm tốt, màu hơi khác ảnh một xíu.", "Dùng ổn trong tầm giá.", "Đóng gói kỹ, chất lượng khá."],
  3: ["Tạm được, không quá xuất sắc.", "Hàng bình thường, giao lâu.", "Chất lượng tương xứng giá tiền thôi."],
  2: ["Sản phẩm không giống mô tả lắm.", "Giao thiếu phụ kiện, shop phản hồi chậm."],
  1: ["Hàng lỗi, đã liên hệ shop đổi trả.", "Rất thất vọng, không nên mua."],
};

export const SELLER_REPLIES = [
  "Cảm ơn bạn đã tin tưởng ủng hộ shop ạ!",
  "Shop xin lỗi vì trải nghiệm chưa tốt, bạn nhắn tin để shop hỗ trợ đổi trả nhé.",
  "Cảm ơn góp ý của bạn, shop sẽ cải thiện ạ.",
];

export const SEARCH_KEYWORDS = ["áo thun", "laptop gaming", "tai nghe bluetooth", "son kem", "giày chạy bộ", "nồi chiên không dầu", "ốp lưng iphone", "giáo trình", "kem chống nắng", "bàn phím cơ", "váy hoa"];
