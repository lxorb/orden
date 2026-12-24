pub const NOT_A_PIN: &str = "pin to|pin notes|pin note|pin this|pin it|pin on|pin board";
pub const ONE_TIME: &str = "\
    otp|otpcode|totp|one time code|one time password|one time passcode|one time pin|\
    onetime code|onetime password|onetimecode|onetimepassword|verification code|\
    verificationcode|verify code|digit code|digit 1|digit 2|digit 3|digit 4|digit 5|digit 6|2fa|\
    two factor|mfa|authenticator code|auth code|authentication code|sms code|login code|\
    sign in code|recovery code|backup code|enter code|your code|einmal code|two step code|\
    security key|code we sent|code you received|pincode|pin code|pin number|passcode|\
    bestätigungs code|bestätigungscode|einmalcode|einmalpasswort|sicherheitscode|zugangscode|\
    anmeldecode|authentifizierungscode|geheimzahl|code de vérification|código de verificación|\
    codice di verifica";
pub const ONE_TIME_ALONE: &str = "code|otp|pin|one time|authenticator";
pub const CARD: &str = "\
    cardnumber|card-number|card_number|card number|ccnum|cc-num|cc_num|creditcard|credit-card|\
    credit card|cvc|cvv|csc|securitycode|security code|security-code|card verification|expiry|\
    expiration|exp-date|exp_date|expdate|valid thru|kartennummer|kreditkarte|prüfnummer|\
    ablaufdatum|gültig bis|numéro de carte|cryptogramme|número de tarjeta|fecha de caducidad|\
    código de seguridad|numero della carta|codice di sicurezza|número do cartão|\
    código de segurança|numer karty|номер карты|номер картки|カード番号|セキュリティコード|卡号|\
    卡號|安全码|카드 번호|kart numarası|số thẻ|nomor kartu";
pub const CARD_WORDS: &str = "card no|cardno|card num|credit card|mm/yy|mm / yy|mm/jj|mm/aa";
pub const NO_PAYMENT_CARD: &str =
    "library|loyalty|member|membership|student|health|insurance|id card|gift";
pub const DISMISSING: &str = "\
    cancel|close|close dialog|close modal|close window|close popup|dismiss|no|stay|stay here|\
    continue shopping|not now|back|go back|never mind|got it|accept cookies|accept all cookies|\
    allow cookies|allow all cookies|reject|reject all|decline|learn more|more info|details|\
    next page|previous page|skip|later|maybe later|x|×|✕|abbrechen|schließen|nein|zurück|später|\
    verstanden|alle cookies akzeptieren|annuler|fermer|non|cancelar|cerrar|annulla|chiudi|\
    annuleren|sluiten|fechar|キャンセル|閉じる|取消|关闭|отмена|закрыть";
pub const KEEPING: &str = "keep|behalten|garder";
pub const DIALOG_DELETING: &str = "\
    deletion|terminated|terminates|terminating|wipes|wiped|wiping|destroyed|destroys|destroying|\
    discard|discards|discarded|discarding|eliminada|eliminados|eliminadas|borrada|supprimés|\
    supprimées|deleted|deletes|deleting|removed|removes|removing|erased|erases|erasing|gelöscht|\
    entfernt|supprimé|supprimée|eliminado|borrado|eliminato|cancellato|rimosso";
pub const DIALOG_PAYING: &str =
    "debited|debits|charged|charge|billed|paid|paying|payment|purchased|bezahlt|zahlung";
pub const IN_ANOTHER_SENSE: &str =
    "free of charge|no charge|without charge|in charge|pay attention";
pub const PAYING: &str = "\
    pay|buy|place order|place your order|checkout|check out|confirm purchase|complete purchase|\
    complete order|submit order|confirm order|purchase|order now|bezahlen|jetzt bezahlen|kaufen|\
    jetzt kaufen|zahlungspflichtig bestellen|kostenpflichtig bestellen|bestellung abschließen|\
    kauf abschließen|zur kasse|zahle|chaufe|payer|acheter|commander|passer la commande|\
    valider la commande|confirmer l'achat|finaliser la commande|paiement|pagar|comprar|\
    realizar pedido|finalizar compra|confirmar compra|tramitar pedido|hacer pedido|paga|\
    acquista|compra|effettua ordine|conferma ordine|procedi all'acquisto|concludi ordine|\
    fazer pedido|finalizar pedido|encomendar|zapłać|kup|zamawiam|zamów|złóż zamówienie|\
    kupuję i płacę|оплатить|купить|оформить заказ|заказать|оплатити|купити|оформити замовлення|\
    замовити|öde|ödeme yap|satın al|siparişi tamamla|sipariş ver|bayar|beli|buat pesanan|tuku|\
    magbayad|bumili|bilhin|mag-order|lipa|nunua|agiza|biya|saya|ይክፈሉ|ግዛ|\
    ادفع|دفع|شراء|اشتر|إتمام الطلب|تأكيد الطلب|پرداخت|خرید|ثبت سفارش|تادیه|ادائیگی|خریدیں|\
    भुगतान|खरीदें|ऑर्डर करें|खरेदी|পেমেন্ট|কিনুন|ચુકવણી|ખરીદો|ਭੁਗਤਾਨ|ਖਰੀਦੋ|செலுத்து|வாங்கு|\
    చెల్లించ|కొనుగోలు|ಪಾವತಿಸಿ|ಖರೀದಿಸಿ|പണമടയ്ക്കുക|വാങ്ങുക|ชำระเงิน|สั่งซื้อ|ငွေပေးချေ|ဝယ်|\
    thanh toán|mua ngay|đặt hàng|đặt mua|支払|購入|注文する|注文を確定|レジに進む|결제|구매|주문하기|\
    支付|付款|购买|提交订单|结算|下单|購買|提交訂單|結帳|下單|俾錢|落單";
pub const SENDING: &str = "\
    send|post|reply|publish|comment|tweet|retweet|repost|senden|absenden|abschicken|schicken|\
    posten|veröffentlichen|antworten|kommentieren|sände|schicke|veröffentliche|antworte|\
    kommentiere|envoyer|publier|répondre|poster|commenter|enviar|publicar|responder|comentar|\
    invia|inviare|pubblica|rispondi|commenta|wyślij|prześlij|opublikuj|publikuj|odpowiedz|\
    skomentuj|отправить|опубликовать|ответить|прокомментировать|комментировать|надіслати|\
    відправити|опублікувати|відповісти|коментувати|gönder|yayınla|yayımla|yanıtla|yorum yap|\
    kirim|hantar|terbitkan|siarkan|balas|komentari|komen|terbitake|bales|wangsuli|ipadala|\
    ilathala|sumagot|tumugon|i-post|magkomento|tuma|chapisha|jibu|aika|wallafa|amsa|ላክ|ይላኩ|አሳትም|\
    إرسال|أرسل|نشر|انشر|رد|ارسال|بفرست|انتشار|پاسخ|لېږل|خپرول|ځواب|بھیجیں|منتشر کن|شائع کریں|\
    جواب دیں|भेजें|भेजो|प्रकाशित|जवाब दें|टिप्पणी करें|पाठवा|उत्तर द्या|পাঠান|প্রকাশ করুন|উত্তর দিন|\
    મોકલો|પ્રકાશિત કરો|જવાબ આપો|ਭੇਜੋ|ਛਾਪੋ|ਜਵਾਬ ਦਿਓ|அனுப்பு|வெளியிடு|பதிலளி|పంపు|పంపండి|\
    ప్రచురించు|ప్రత్యుత్తరం|ಕಳುಹಿಸಿ|ಪ್ರಕಟಿಸಿ|ಉತ್ತರಿಸಿ|അയയ്ക്കുക|പ്രസിദ്ധീകരിക്കുക|മറുപടി|\
    ส่งข้อความ|โพสต์|เผยแพร่|ตอบกลับ|ပို့ရန်|ထုတ်ပြန်|ပြန်စာ|gửi|xuất bản|trả lời|bình luận|\
    送信|投稿|返信|公開する|보내기|전송|게시하기|답장|댓글 달기|\
    发送|发布|发表|回复|發送|傳送|發佈|發布|發表|回覆|送出";
pub const SENDING_ALONE: &str = "ส่ง|đăng|ပို့|게시|公開|送る";
pub const NOT_SENDING: &str = "post code|post office";
pub const SUBMITTING: &str = "submit|soumettre|submeter|einreichen|übermitteln|提交|提出|제출";
pub const RECIPIENTS: &str = "\
    recipient|recipients|empfänger|destinataire|destinataires|destinatario|destinatarios|\
    destinatari|destinatário|destinatários|odbiorca|odbiorcy|получатель|получатели|адресат|\
    одержувач|отримувач|alıcı|alıcılar|penerima|tatanggap|mpokeaji|ተቀባይ|المستلم|المستلمين|\
    گیرنده|وصول کنندہ|प्राप्तकर्ता|প্রাপক|પ્રાપ્તકર્તા|ਪ੍ਰਾਪਤਕਰਤਾ|பெறுநர்|గ్రహీత|ಸ್ವೀಕರಿಸುವವರು|\
    സ്വീകർത്താവ്|ผู้รับ|လက်ခံသူ|người nhận|宛先|받는 사람|수신자|收件人|收件者";
pub const ADDRESSED_ALONE: &str =
    "to|cc|bcc|send to|an|à|a|para|do|кому|kime|kepada|kwa|إلى|به|ته|को|प्रति|প্রতি|ถึง|đến";
pub const MESSAGES: &str = "\
    message|reply|comment|chat|nachricht|antwort|kommentar|réponse|commentaire|mensaje|\
    respuesta|comentario|messaggio|risposta|commento|mensagem|resposta|comentário|wiadomość|\
    odpowiedź|komentarz|сообщение|ответ|комментарий|повідомлення|відповідь|коментар|mesaj|yanıt|\
    yorum|pesan|balasan|komentar|mesej|komen|pesen|mensahe|sagot|komento|ujumbe|jibu|maoni|saƙo|\
    amsa|sharhi|መልእክት|አስተያየት|رسالة|الرسالة|رد|تعليق|پیام|پاسخ|نظر|پیغام|ځواب|جواب|تبصرہ|\
    संदेश|जवाब|टिप्पणी|বার্তা|মন্তব্য|উত্তর|સંદેશ|ટિપ્પણી|ਸੁਨੇਹਾ|ਟਿੱਪਣੀ|செய்தி|கருத்து|సందేశం|\
    వ్యాఖ్య|ಸಂದೇಶ|ಕಾಮೆಂಟ್|സന്ദേശം|കമന്റ്|ข้อความ|ความคิดเห็น|ตอบกลับ|မက်ဆေ့ချ်|မှတ်ချက်|\
    tin nhắn|trả lời|bình luận|メッセージ|返信|コメント|메시지|답장|댓글|\
    消息|信息|回复|评论|訊息|回覆|留言|評論";
pub const SIGNING_IN: &str = "\
    sign in|log in|login|log on|anmelden|einloggen|aamelde|iilogge|se connecter|connexion|\
    iniciar sesión|iniciar sessão|acceder|entrar|accedi|zaloguj|войти|увійти|oturum aç|\
    giriş yap|masuk|mlebu|mag-sign in|mag-log in|ingia|shiga|ግባ|تسجيل الدخول|ورود|ننوتل|\
    سائن ان|لاگ ان|साइन इन|लॉग इन|সাইন ইন|સાઇન ઇન|ਸਾਈਨ ਇਨ|உள்நுழை|సైన్ ఇన్|ಸೈನ್ ಇನ್|സൈൻ ഇൻ|\
    เข้าสู่ระบบ|အကောင့်ဝင်|đăng nhập|サインイン|ログイン|로그인|登录|登入|登錄";
pub const DELETING: &str = "\
    delete|remove|erase|löschen|entfernen|endgültig löschen|lösche|entferne|supprimer|effacer|\
    eliminar|borrar|suprimir|quitar|elimina|cancella|rimuovi|excluir|apagar|remover|usuń|skasuj|\
    wymaż|удалить|стереть|видалити|стерти|sil|kaldır|hapus|padam|buang|busak|tanggalin|burahin|\
    futa|ondoa|goge|cire|ሰርዝ|حذف|احذف|إزالة|مسح|پاک کردن|ہٹائیں|हटाएं|मिटाएं|हटवा|মুছুন|\
    કાઢી નાખો|ਮਿਟਾਓ|நீக்கு|తొలగించు|ಅಳಿಸಿ|ഇല്ലാതാക്കുക|ลบ|ဖျက်|xóa|xòa|gỡ bỏ|\
    削除|消去|삭제|제거|删除|移除|清除|刪除";
