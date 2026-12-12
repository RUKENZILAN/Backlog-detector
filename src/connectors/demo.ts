import type { Connector, Ticket } from '../core/types.ts';

const t = (key: string, bucket: Ticket['bucket'], title: string, description: string, acceptanceCriteria: string[], extra: Partial<Ticket> = {}): Ticket =>
  ({ id: key, key, title, description, acceptanceCriteria, bucket, type: 'Story', done: bucket === 'previous', priority: 3, links: [], ...extra });

export const DEMO_TICKETS: Ticket[] = [
  t('PAY-101', 'active', 'Oturum zaman aşımı', 'Güvenlik ekibinin talebi.',
    ['Kullanıcı oturumu 15 dakika hareketsizlik sonunda kapanır.'], { priority: 1, points: 5 }),
  t('PAY-102', 'active', 'Mobil oturum süresi', 'Satış ekibi kurumsal müşteriye söz verdi.',
    ['Kullanıcı oturumu 30 dakika hareketsizlik sonunda kapanır.'], { priority: 2, points: 3 }),
  t('PAY-103', 'active', 'Ödeme ekranı yenileme', 'Ekran elden geçecek.',
    ['Ödeme sayfası hızlı açılmalı.', 'Form kullanıcı dostu olmalı.'], { priority: 2, points: 8 }),
  t('PAY-104', 'active', 'Kayıtlı kartla tek tık ödeme', 'PAY-110 tamamlandıktan sonra yapılabilir.',
    ['Kayıtlı kart seçildiğinde ödeme en fazla 2 adımda biter.'], { points: 5 }),
  t('PAY-105', 'active', 'Fatura PDF dışa aktarma', 'Muhasebe için fatura PDF olarak indirilebilsin.',
    ['Fatura PDF dosyası 5 saniye içinde indirilir.']),
  t('PAY-106', 'active', 'İade bildirimi e-postası', 'İade onaylanınca müşteriye e-posta gider. Sorumlu: ayse.demir@ornek.com',
    ['İade onayından sonra 5 dakika içinde e-posta gönderilir.'], { links: [{ type: 'blocked_by', key: 'PAY-111' }] }),
  t('PAY-110', 'backlog', 'Kart saklama altyapısı', 'Kart bilgileri token olarak saklanır.', ['PAN veritabanında tutulmaz.'], { type: 'Task' }),
  t('PAY-111', 'backlog', 'E-posta gönderim servisi', 'Kuyruk tabanlı gönderim servisi.', [], { type: 'Task' }),
  t('PAY-112', 'backlog', 'Raporlama iyileştirmesi', 'Satış istedi.', ['Raporlar daha iyi olmalı.']),
  t('PAY-090', 'previous', 'Fatura PDF indirme', 'Muhasebe için fatura PDF olarak indirilebilsin.', ['Fatura PDF dosyası indirilir.']),
  t('PAY-091', 'previous', 'Parola sıfırlama', 'E-posta ile sıfırlama.', ['Bağlantı 1 saat geçerlidir.']),
];

export function demoConnector(): Connector & { comments: { key: string; body: string }[] } {
  const comments: { key: string; body: string }[] = [];
  return {
    name: 'demo', comments,
    fetchTickets: async () => structuredClone(DEMO_TICKETS),
    addComment: async (ticket, body) => { comments.push({ key: ticket.key, body }); },
  };
}
