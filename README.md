# Backlog Dedektörü (MVP)

Jira veya Linear'daki aktif sprint, backlog ve önceki sprinti denetler. PO onaylamadan hiçbir ticket'a yazmaz.

## Çalıştırma
Node 22+ gerekir.

    npm install
    npm run build && npm start      # http://127.0.0.1:8787  (demo verisi)

Geliştirme: `npm run dev` (http://localhost:5173). Test: `npm test`, tip kontrolü: `npm run typecheck`.

## Gerçek veriye bağlama
`.env.example` dosyasını `.env` olarak kopyalayın.
- **Jira Cloud:** `SOURCE=jira`, API token, proje anahtarı ve **scrum** board kimliği.
- **Linear:** `SOURCE=linear`, kişisel API anahtarı ve takım UUID'si.
- **LLM katmanı:** `LLM_ENABLED=true` + `ANTHROPIC_API_KEY`. Kapalıyken ticket metni dışarı çıkmaz.

## Dört kural
| Kural | LLM kapalıyken | LLM açıkken ek olarak |
|---|---|---|
| Çelişen gereksinim | Benzer cümlelerde farklı sayı, zorunlu/isteğe bağlı çatışması | Anlamsal çelişki |
| Ölçülemeyen AC | TR/EN belirsiz ifade listesi, eksik AC | Listede olmayan belirsizlikler |
| Eksik bağımlılık | Bağlanmamış ticket atfı, sprint dışı engelleyici | Metinden çıkan örtük bağımlılık |
| Önceki sprintle örtüşme | Metin benzerliği | Farklı sözcüklerle aynı kapsam |

**Risk (0-100)** = kural ağırlığı (80/70/60/50) × güven × (aktif sprint 1,2 / değilse 0,8) + öncelik ve büyüklük payı.

## Gürültü kontrolü
- `CONFIDENCE_THRESHOLD` (0,65) altı gösterilmez.
- "Yanlış alarm" denen bulgu, ticket metni değişmedikçe geri gelmez.
- En az 5 karardan sonra onayı %30'un altında kalan kural kendiliğinden susar.
- LLM bulgusundaki alıntı ticket metninde birebir yoksa bulgu atılır.

## Güvenlik
- LLM'e gitmeden e-posta, telefon, TCKN, IBAN, kart, IP, URL, anahtar/parola ve `MASK_TERMS` maskelenir.
  Desen tabanlıdır: kişi ve müşteri adları `MASK_TERMS` listesinde değilse **maskelenmez**.
- **Sıfır saklama (ZDR) kodla açılmaz.** Anthropic ile kurum düzeyinde anlaşma gerekir.
- Diske yalnızca bulgu kimliği, kural, karar ve susturma ayarı yazılır (`data/`).
- Varsayılan olarak yalnızca localhost dinlenir. Ağa açmak için `APP_TOKEN` ve önünde TLS gerekir.

## MVP sınırları
- Tek takım, tek ortak erişim anahtarı; kullanıcı bazlı yetki, SSO ve denetim kaydı yok.
- Her kovadan en fazla yaklaşık 200 ticket okunur, fazlası uyarısız atlanır.
- Tarama elle başlatılır; webhook ve zamanlama yok.
- 80'den büyük backlogda LLM partilerle çalışır; sözcük benzerliği olmayan uzak çiftler kaçabilir.
- Sprint ortasında eklenen iş (scope creep) takibi, Slack/PR/destek bileti korelasyonu yok.
- Jira/Linear içinde yan panel yok; ayrı web paneli.
