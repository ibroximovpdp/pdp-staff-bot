-- NAMUNAVIY (demo) ma'lumotlar: ismlar va Telegram ID'lar o'ylab topilgan.
-- Boshlang'ich ma'lumotlar: PDP hududi, adminlar, bo'limlar, ish jadvallari, AXO xodimlari.
-- Telefon raqamlar manbada yo'q edi: admin ularni bot orqali kiritadi («👥 Xodimlar» → «📵 Raqamsizlar»).

INSERT INTO settings (key, value) VALUES
  ('zone_name',      'PDP University'),
  ('zone_lat',       '41.234382'),
  ('zone_lon',       '69.21574'),
  ('zone_radius_m',  '120'),
  ('max_accuracy_m', '150'),   -- GPS aniqligi shundan yomon bo'lsa qabul qilinmaydi
  ('grace_min',      '0'),     -- kechikish hisoblanmaydigan daqiqalar
  ('require_gps',    '1'),     -- 1: xaritadan tanlangan (GPS aniqligi yo'q) nuqta qabul qilinmaydi
  ('report_delay_min','15'),
  ('start_date',     '2026-12-17');  -- bot ishga tushgan kun: undan oldingi kunlar «kelmadi» hisoblanmaydi

INSERT INTO admins (telegram_id) VALUES (100000001), (100000002);

INSERT INTO departments (id, name) VALUES (1, 'AXO Universitet'), (2, 'AXO School');

INSERT INTO schedules (id, name, start_min, end_min, days) VALUES
  (1, 'Du–Ju 06:00–20:00',  360, 1200, '1,2,3,4,5'),
  (2, 'Du–Ju 06:00–15:00',  360,  900, '1,2,3,4,5'),
  (3, 'Du–Ju 06:30–20:30',  390, 1230, '1,2,3,4,5'),
  (4, 'Du–Ju 07:00–21:00',  420, 1260, '1,2,3,4,5'),
  (5, 'Du–Ju 08:00–17:00',  480, 1020, '1,2,3,4,5'),
  (6, 'Du–Ju 08:00–22:00',  480, 1320, '1,2,3,4,5'),
  (7, 'Du–Ju 17:00–21:00', 1020, 1260, '1,2,3,4,5'),
  (8, 'Du–Ju 18:00–22:00', 1080, 1320, '1,2,3,4,5');

INSERT INTO employees (code, full_name, position, department_id, schedule_id) VALUES
  ('EMP-0001', 'Karimov Anvar',                 'Bo''lim boshlig''i',          1, NULL),
  ('EMP-0002', 'Rahimov Botir',                     'Boshliq yordamchisi',         1, NULL),
  ('EMP-0003', 'Tursunov Davron',                      'Komendant',                   1, NULL),
  ('EMP-0004', 'Ergashev Eldor',                    'Komendant',                   1, NULL),
  ('EMP-0005', 'Normatov Farhod',                       'Qo''riqchi',                  1, NULL),
  ('EMP-0006', 'Yoqubov Gulom',                   'Qo''riqchi',                  1, NULL),
  ('EMP-0007', 'Saidov Hasan',              'Qo''riqchi',                  1, NULL),
  ('EMP-0008', 'Olimov Ilhom',                   'Texnik',                      1, NULL),
  ('EMP-0009', 'Hakimov Jamshid',                     'Elektrik (Universitet + School)', 1, NULL),
  ('EMP-0010', 'Karimova Aziza Demo qizi',      'Farrosh (ko''cha supurish)',  1, 2),
  ('EMP-0011', 'Rahimova Barno Demo qizi',         'Farrosh',                     1, 1),
  ('EMP-0012', 'Tursunova Charos',                     'Farrosh',                     1, 8),
  ('EMP-0013', 'Ergasheva Dildora',                 'Farrosh',                     1, 4),
  ('EMP-0014', 'Normatova Feruza Demo qizi',   'Farrosh',                     1, 3),
  ('EMP-0015', 'Yoqubova Gulnora Demo qizi','Farrosh',                     1, 1),
  ('EMP-0016', 'Saidova Hilola',                     'Farrosh',                     1, 5),
  ('EMP-0017', 'Olimova Iroda Demo qizi',     'Farrosh',                     1, 7),
  ('EMP-0018', 'Hakimova Kamola',                     'Farrosh',                     1, 7),
  ('EMP-0019', 'Aliyev Laziz',           'Internet texnik',             1, NULL),
  ('EMP-0020', 'Valiyev Mansur',                  'Texnik IT',                   1, NULL),
  ('EMP-0021', 'Sobirov Nodir',                 'Texnik',                      2, NULL),
  ('EMP-0022', 'Aliyeva Ozoda',                    'Farrosh',                     2, 6),
  ('EMP-0023', 'Valiyeva Parvina',                   'Farrosh',                     2, 5),
  ('EMP-0024', 'Sobirova Robiya',                       'Farrosh',                     2, 4),
  ('EMP-0025', 'Umarova Sevinch',                     'Farrosh',                     2, NULL),
  ('EMP-0026', 'Umarova Tabassum',                   'Tibbiyot hamshirasi',         2, NULL);
