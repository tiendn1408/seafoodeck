# Mẫu tình huống HS có bước dẫn và ghi chú bẫy (BẢN NHÁP)

Đây là bản nháp soạn từ nguồn công khai. Người nắm biểu thuế phải đối chiếu từng tình huống với biểu thuế Việt Nam đang có hiệu lực trước khi nhập vào Studio. Chưa có nội dung nào được kiểm chứng. Các nguồn bất đồng với nhau ở một số phân nhóm, nên mã đầy đủ (6 hoặc 8 số) được để trống dưới dạng `<mã cần đối chiếu>`. Chỉ các số chương và nhóm (4 số) bên dưới là điểm xuất phát để kiểm tra.

Nguồn đã dùng:

- https://hscodeatlas.com/product/frozen-shrimp-hs-code
- https://www.freightamigo.com/en/blog/hs-code/hs-code-for-shrimp/
- https://thuvienphapluat.vn/cong-van/Xuat-nhap-khau/Cong-van-461-TCHQ-TXNK-2021-phan-loai-mat-hang-Cha-ca-dong-lanh-464750.aspx

Cách nhập: loại "Đủ dữ kiện để chọn mã", thêm tối đa 3 bước dẫn (câu hỏi, đáp án đúng, đáp án sai, ghi chú bẫy), rồi mã gây nhiễu.

## Tình huống 1: Tôm hấp còn vỏ, đông lạnh

Đề bài: Tôm sú hấp chín, còn nguyên vỏ, cấp đông nguyên con. Chọn mã HS.

- Bước 1. Câu hỏi: Hàng này thuộc chương nào?
  - Đúng: Chương 03 (động vật giáp xác)
  - Sai: Chương 16 (chế phẩm từ thủy sản)
  - Bẫy: Hấp hay luộc chín không tự động đưa tôm sang chương 16. Tôm còn vỏ, đông lạnh, đã hấp hoặc luộc vẫn ở nhóm 0306.
- Bước 2. Câu hỏi: Nhóm nào phù hợp?
  - Đúng: Nhóm 0306 (giáp xác, kể cả đã hấp hoặc luộc chín)
  - Sai: Nhóm 1605
  - Bẫy: Điều kiện để sang 1605 là chế biến thêm (ví dụ bóc vỏ rồi nấu chín), không phải chỉ hấp còn vỏ.
- Câu hỏi cuối: chọn mã đầy đủ. Đáp án đúng: `<mã cần đối chiếu>` (thuộc nhóm 0306). Mã gây nhiễu: lấy từ nhóm 1605 và từ mã tôm tươi hoặc ướp lạnh.

## Tình huống 2: Tôm bóc vỏ rồi nấu chín (KHÔNG CHẮC, nguồn không thống nhất)

Cảnh báo: nguồn không thống nhất về hàng này. Một số biểu thuế xếp tôm bóc vỏ, nấu chín, đông lạnh vào nhóm 0306, số khác cho rằng chuyển sang 1605. Người rành biểu thuế phải xác nhận rồi mới dùng. Không nhập vào Studio nếu chưa xác nhận, và nếu kết luận khác với bản nháp thì sửa lại các bước.

Đề bài: Tôm đã bóc vỏ, nấu chín, cấp đông. Chọn mã HS.

- Bước 1. Câu hỏi: Tôm đã được bóc vỏ trước khi nấu chưa?
  - Đúng: Có, bóc vỏ rồi mới nấu
  - Sai: Không, nấu khi còn vỏ
  - Bẫy (cần xác nhận): Thứ tự bóc vỏ và nấu có thể ảnh hưởng nhóm. Nấu còn vỏ thì xem tình huống 1.
- Bước 2. Câu hỏi: Nhóm nào phù hợp? (đáp án đúng chưa xác định, chọn một trong hai sau khi đối chiếu)
  - Ứng viên: Nhóm 1605 hoặc nhóm 0306
  - Bẫy (cần xác nhận): Chưa rõ bóc vỏ rồi nấu chín có được coi là chế biến thêm để sang chương 16 hay vẫn ở 0306.
- Câu hỏi cuối: chọn mã đầy đủ. Đáp án đúng: `<mã cần đối chiếu>`.

## Tình huống 3: Tôm tẩm bột chiên xù, đông lạnh

Đề bài: Tôm tẩm bột chiên xù, đã chiên sơ, cấp đông. Chọn mã HS.

- Bước 1. Câu hỏi: Tôm có được tẩm bột hoặc chiên không?
  - Đúng: Có, tẩm bột chiên xù
  - Sai: Không, chỉ cấp đông
  - Bẫy: Chữ "đông lạnh" không đủ để giữ hàng ở chương 03. Lớp bột và chiên là chế biến thêm.
- Bước 2. Câu hỏi: Hàng thuộc chương nào?
  - Đúng: Chương 16
  - Sai: Chương 03
  - Bẫy: Hàng đã tẩm bột chiên xù thuộc chương 16 dù vẫn đông lạnh.
- Câu hỏi cuối: chọn mã đầy đủ. Đáp án đúng: `<mã cần đối chiếu>` (chương 16).

## Tình huống 4: Cá phi lê đông lạnh

Đề bài: Cá phi lê đông lạnh, không tẩm ướp, không nấu. Chọn mã HS.

- Bước 1. Câu hỏi: Cá ở dạng nguyên con hay phi lê?
  - Đúng: Phi lê
  - Sai: Nguyên con
  - Bẫy: Cá phi lê không dùng nhóm cá nguyên con.
- Bước 2. Câu hỏi: Nhóm nào phù hợp?
  - Đúng: Nhóm 0304 (phi lê và thịt cá khác)
  - Sai: Nhóm 0303 (cá đông lạnh nguyên con)
  - Bẫy: Cá cùng loài nhưng đã phi lê thì chuyển từ 0303 sang 0304.
- Câu hỏi cuối: chọn mã đầy đủ. Đáp án đúng: `<mã cần đối chiếu>` (thuộc nhóm 0304). Phân nhóm con theo loài cá: người đối chiếu xác nhận theo loài cụ thể.

## Tình huống 5: Chả cá

Đề bài: Chả cá làm từ thịt cá xay, tạo hình, cấp đông. Chọn mã HS.

- Bước 1. Câu hỏi: Hàng còn là thịt cá nguyên dạng hay đã xay nhuyễn, tạo hình?
  - Đúng: Đã xay nhuyễn và tạo hình
  - Sai: Còn là miếng thịt cá nguyên dạng
  - Bẫy: Cá xay tạo hình là chế phẩm, không phải thịt cá của nhóm 0304.
- Bước 2. Câu hỏi: Nhóm nào phù hợp?
  - Đúng: Nhóm 1604
  - Sai: Nhóm 0304
  - Bẫy: Chả cá thuộc nhóm 1604 dù đông lạnh. Công văn 461/TCHQ-TXNK năm 2021 bàn về việc phân loại mặt hàng này.
- Câu hỏi cuối: chọn mã đầy đủ. Đáp án đúng: `<mã cần đối chiếu>` (thuộc nhóm 1604).
