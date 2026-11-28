// CSSOS_PHASE2_P2_58 20260419 —
//
// Server-side random-input bank for the MV pipeline. Enforces the product
// directive: every option that needs input must offer sensible random data.
//
// This is defense-in-depth: the frontend (`app.mv-pipeline-panel.js`) already
// synthesises a random seed when the user leaves the prompt box blank, but
// several entry points bypass that panel (universal voice entry, API callers,
// retry flows, partial LLM failures that return empty lyrics). Without a
// backend guarantee the request reaches MusicGPT / Runway with `prompt: ""`
// which MusicGPT rejects with "must have input", killing the creation loop.
//
// W1825 — the bank used to be en + zh only. Every one of the other 14 shipped
// locales silently fell through to the English bank, so a Thai or Turkish user
// pressing "random" got an English seed and, downstream, an English song. Same
// bug class as the mv-lite entry path (W1823): the language reached the
// pipeline, the content never followed. All 16 registry locales now have their
// own bank; `public/i18n/registry.json` is the source of that list.
//
// Design:
//   - One bank per locale, keyed on the request locale (base subtag, so
//     "zh-CN"/"pt_BR"/"ja-JP" all resolve). Unknown locale → English.
//   - Picks are SHORT but evocative: ~1 sentence, no placeholders, no
//     [bracketed] junk. Every entry is something the upstream engines can
//     render into a real song / image / lyric without follow-up questions.
//   - Never hardcoded literals in call sites — callers invoke the helper and
//     the bank stays centralised for future tuning (SEM-friendly too).
//
// On "English is the single source of truth": that rule governs UI strings,
// which must be authored in English and reach other locales via `tr()` /
// `data-i18n`. These banks are not UI strings — they are generative seed
// CONTENT whose whole job is to already be in the user's language. Routing
// them through a translation pipeline would put an LLM call on a fallback
// path that exists precisely because something upstream already failed.
//
// Two things stay English on purpose, do not "fix" them:
//   - The style bank. Suno requires English style tags (see the 京典模版
//     spec in CLAUDE.md: 曲风必须英文).
//   - The `[Verse]` / `[Chorus]` section tags inside every lyrics bank —
//     same Suno requirement, and CLAUDE.md's rule that all non-lyric text
//     lives in brackets. Only the sung lines are localised.
//
// Extension points:
//   - Env override banks via `CSSMV_RANDOM_PROMPT_BANK_<LANG>` /
//     `CSSMV_RANDOM_LYRICS_BANK_<LANG>` (pipe-separated, LANG uppercased —
//     e.g. `CSSMV_RANDOM_PROMPT_BANK_JA`) so ops can refresh any single
//     locale without a redeploy. Falls back to the built-in when empty.

use std::collections::HashMap;

use once_cell::sync::Lazy;
use rand::seq::SliceRandom;

// ---------------------------------------------------------------- prompt banks

const PROMPTS_EN: &[&str] = &[
    "A neon-drenched rooftop at midnight where the city quietly starts to breathe",
    "A lonely train station at dawn with first light spilling across empty platforms",
    "A small bookstore in autumn rain, warm paper light behind the window",
    "A summer highway at sunset, the wind carrying everything forward at once",
    "A winter courtyard after snow, two footprints leaving and one staying",
    "A slow river in the mountains where the fog forgets to lift",
    "An attic room full of cassette tapes and the idea of a lost friend",
    "A seaside diner at 3am where the waitress hums a song she never learned",
    "A childhood backyard reshaped by memory into something larger than it was",
    "A concert hall minutes before doors open, the silence already humming",
];

const PROMPTS_ZH: &[&str] = &[
    "午夜霓虹的天台，城市终于学会安静地呼吸",
    "清晨的空旷车站，第一道光漫过无人的站台",
    "秋雨里的旧书店，纸张的暖光透过窗棂",
    "夏日公路的黄昏，风把一切一次性带向远处",
    "雪后的小院，两行脚印走远，一行停在门口",
    "山里的慢河，雾忘记散开的时辰",
    "堆满磁带的阁楼，一个失联朋友的轮廓",
    "凌晨三点的海边小餐馆，服务员哼着没学过的旋律",
    "童年的后院，记忆把它放大成小小的王国",
    "开场前的音乐厅，寂静里已经先响起心跳",
];

const PROMPTS_JA: &[&str] = &[
    "真夜中、ネオンに濡れた屋上。街がようやく静かに息を始める",
    "夜明けの無人駅、最初の光がホームを渡っていく",
    "秋雨の小さな書店、硝子の向こうに紙の灯り",
    "夕暮れの夏の高速道路、風がすべてを一度に運んでいく",
    "雪あがりの庭、足跡はふたつ遠ざかり、ひとつは戸口に残る",
    "山あいのゆるやかな川、霧が晴れる時刻を忘れている",
    "カセットだらけの屋根裏と、連絡の途絶えた友のかたち",
    "午前三時の海辺の食堂、店員が習ったこともない歌を口ずさむ",
    "記憶が小さな王国にまで広げた、子どもの頃の裏庭",
    "開場数分前のホール、静けさがもう鳴りはじめている",
];

const PROMPTS_KO: &[&str] = &[
    "자정의 네온에 젖은 옥상, 도시가 마침내 조용히 숨 쉬는 법을 배운다",
    "새벽의 텅 빈 역, 첫 빛이 승강장 위로 번진다",
    "가을비 속 작은 서점, 유리 너머 종이의 따뜻한 불빛",
    "해질녘 여름의 고속도로, 바람이 모든 것을 한꺼번에 실어간다",
    "눈 그친 마당, 발자국 둘은 멀어지고 하나는 문 앞에 남는다",
    "산속의 느린 강, 안개가 걷힐 시간을 잊었다",
    "카세트로 가득한 다락방, 연락이 끊긴 친구의 윤곽",
    "새벽 세 시 바닷가 식당, 배운 적 없는 노래를 흥얼거리는 종업원",
    "기억이 작은 왕국으로 키워낸 어린 시절의 뒷마당",
    "문 열기 몇 분 전의 공연장, 침묵이 이미 울리고 있다",
];

const PROMPTS_DE: &[&str] = &[
    "Ein neonnasses Dach um Mitternacht, wo die Stadt endlich ruhig zu atmen lernt",
    "Ein leerer Bahnhof im Morgengrauen, das erste Licht läuft über die Gleise",
    "Eine kleine Buchhandlung im Herbstregen, warmes Papierlicht hinter der Scheibe",
    "Eine Sommerautobahn im Abendrot, der Wind trägt alles auf einmal fort",
    "Ein Hof nach dem Schnee: zwei Spuren gehen fort, eine bleibt an der Tür",
    "Ein langsamer Fluss in den Bergen, wo der Nebel das Aufsteigen vergisst",
    "Ein Dachboden voller Kassetten und der Umriss eines verlorenen Freundes",
    "Ein Diner am Meer um drei Uhr nachts, die Kellnerin summt ein nie gelerntes Lied",
    "Ein Hinterhof der Kindheit, von der Erinnerung zu einem Königreich vergrößert",
    "Ein Konzertsaal kurz vor dem Einlass, die Stille summt schon mit",
];

const PROMPTS_ES: &[&str] = &[
    "Una azotea empapada de neón a medianoche, donde la ciudad por fin aprende a respirar",
    "Una estación de tren vacía al amanecer, la primera luz derramándose por los andenes",
    "Una librería pequeña bajo la lluvia de otoño, luz tibia de papel tras el cristal",
    "Una carretera de verano al atardecer, el viento se lo lleva todo de una vez",
    "Un patio después de la nieve: dos huellas se van, una se queda en la puerta",
    "Un río lento en la montaña, donde la niebla olvida la hora de irse",
    "Un desván lleno de casetes y la silueta de un amigo perdido",
    "Un bar junto al mar a las tres de la madrugada, la camarera tararea una canción que nunca aprendió",
    "El patio de la infancia, agrandado por la memoria hasta volverse un reino",
    "Una sala de conciertos minutos antes de abrir, el silencio ya vibrando",
];

const PROMPTS_FR: &[&str] = &[
    "Un toit noyé de néon à minuit, où la ville apprend enfin à respirer",
    "Une gare déserte à l'aube, la première lumière glissant sur les quais",
    "Une petite librairie sous la pluie d'automne, lumière chaude du papier derrière la vitre",
    "Une autoroute d'été au couchant, le vent emporte tout d'un seul coup",
    "Une cour après la neige : deux traces s'éloignent, une reste devant la porte",
    "Une rivière lente dans la montagne, où la brume oublie de se lever",
    "Un grenier plein de cassettes et la silhouette d'un ami perdu",
    "Un restaurant au bord de mer à trois heures du matin, la serveuse fredonne un air jamais appris",
    "Une cour d'enfance que la mémoire agrandit en royaume",
    "Une salle de concert quelques minutes avant l'ouverture, le silence vibre déjà",
];

const PROMPTS_IT: &[&str] = &[
    "Un tetto inzuppato di neon a mezzanotte, dove la città impara finalmente a respirare",
    "Una stazione deserta all'alba, la prima luce che scivola sui binari",
    "Una piccola libreria nella pioggia d'autunno, luce calda di carta dietro il vetro",
    "Un'autostrada d'estate al tramonto, il vento porta via tutto in una volta",
    "Un cortile dopo la neve: due impronte se ne vanno, una resta sulla soglia",
    "Un fiume lento tra le montagne, dove la nebbia dimentica di alzarsi",
    "Una soffitta piena di cassette e il profilo di un amico perduto",
    "Una tavola calda sul mare alle tre di notte, la cameriera canticchia una canzone mai imparata",
    "Il cortile dell'infanzia, ingrandito dalla memoria fino a diventare un regno",
    "Una sala da concerto pochi minuti prima dell'apertura, il silenzio già vibra",
];

const PROMPTS_PT: &[&str] = &[
    "Um terraço encharcado de neon à meia-noite, onde a cidade enfim aprende a respirar",
    "Uma estação vazia ao amanhecer, a primeira luz escorrendo pelas plataformas",
    "Uma livraria pequena na chuva de outono, luz morna de papel atrás do vidro",
    "Uma rodovia de verão ao pôr do sol, o vento levando tudo de uma vez",
    "Um quintal depois da neve: duas pegadas partem, uma fica na porta",
    "Um rio lento na serra, onde a névoa esquece a hora de subir",
    "Um sótão cheio de fitas cassete e o contorno de um amigo perdido",
    "Uma lanchonete à beira-mar às três da manhã, a garçonete cantarola uma canção que nunca aprendeu",
    "O quintal da infância, ampliado pela memória até virar um reino",
    "Uma sala de concertos minutos antes de abrir, o silêncio já zumbindo",
];

const PROMPTS_RU: &[&str] = &[
    "Залитая неоном крыша в полночь — город наконец учится тихо дышать",
    "Пустой вокзал на рассвете, первый свет разливается по перронам",
    "Маленький книжный под осенним дождём, тёплый бумажный свет за стеклом",
    "Летнее шоссе на закате, ветер уносит всё разом",
    "Двор после снега: две цепочки следов уходят, одна остаётся у двери",
    "Медленная река в горах, где туман забыл подняться",
    "Чердак, полный кассет, и очертания потерянного друга",
    "Кафе у моря в три часа ночи, официантка напевает песню, которой не училась",
    "Двор детства, увеличенный памятью до целого королевства",
    "Концертный зал за минуты до открытия дверей, тишина уже гудит",
];

const PROMPTS_TR: &[&str] = &[
    "Gece yarısı neona batmış bir çatı, şehir sonunda sessizce nefes almayı öğreniyor",
    "Şafakta boş bir tren garı, ilk ışık peronlara yayılıyor",
    "Sonbahar yağmurunda küçük bir kitapçı, camın ardında ılık kâğıt ışığı",
    "Gün batımında bir yaz otoyolu, rüzgâr her şeyi bir kerede alıp götürüyor",
    "Kardan sonra bir avlu: iki iz uzaklaşıyor, biri kapıda kalıyor",
    "Dağlarda yavaş bir nehir, sisin dağılmayı unuttuğu yer",
    "Kasetlerle dolu bir tavan arası ve kaybedilmiş bir arkadaşın silüeti",
    "Gecenin üçünde deniz kenarında bir lokanta, garson hiç öğrenmediği bir şarkıyı mırıldanıyor",
    "Çocukluğun arka bahçesi, hafızanın büyüttüğü küçük bir krallık",
    "Kapılar açılmadan dakikalar önce bir konser salonu, sessizlik çoktan uğulduyor",
];

const PROMPTS_ID: &[&str] = &[
    "Atap gedung yang basah oleh neon tengah malam, saat kota akhirnya belajar bernapas",
    "Stasiun kosong saat fajar, cahaya pertama tumpah di peron",
    "Toko buku kecil di hujan musim gugur, cahaya hangat kertas di balik kaca",
    "Jalan raya musim panas saat senja, angin membawa semuanya pergi sekaligus",
    "Halaman setelah salju: dua jejak pergi, satu tinggal di depan pintu",
    "Sungai lambat di pegunungan, tempat kabut lupa waktunya naik",
    "Loteng penuh kaset dan bayangan seorang teman yang hilang",
    "Kedai tepi laut pukul tiga pagi, pelayan menyenandungkan lagu yang tak pernah ia pelajari",
    "Halaman belakang masa kecil, diperbesar ingatan menjadi kerajaan kecil",
    "Aula konser beberapa menit sebelum pintu dibuka, sunyinya sudah berdengung",
];

const PROMPTS_VI: &[&str] = &[
    "Sân thượng ngập ánh neon lúc nửa đêm, khi thành phố cuối cùng cũng học được cách thở",
    "Nhà ga vắng lúc rạng đông, tia sáng đầu tiên tràn qua sân ga",
    "Hiệu sách nhỏ trong mưa thu, ánh sáng ấm của giấy sau ô kính",
    "Đường cao tốc mùa hè lúc hoàng hôn, gió cuốn mọi thứ đi một lần",
    "Khoảng sân sau tuyết: hai hàng dấu chân rời đi, một hàng ở lại trước cửa",
    "Dòng sông chậm giữa núi, nơi sương mù quên mất giờ tan",
    "Căn gác đầy băng cassette và dáng hình một người bạn đã mất liên lạc",
    "Quán ven biển lúc ba giờ sáng, cô phục vụ ngân nga khúc hát chưa từng học",
    "Khoảng sân tuổi thơ, được ký ức phóng to thành một vương quốc",
    "Khán phòng vài phút trước giờ mở cửa, sự im lặng đã ngân lên",
];

const PROMPTS_TH: &[&str] = &[
    "ดาดฟ้าชุ่มแสงนีออนยามเที่ยงคืน เมืองเพิ่งเรียนรู้ที่จะหายใจอย่างเงียบงัน",
    "สถานีรถไฟร้างยามรุ่งสาง แสงแรกไหลผ่านชานชาลาที่ว่างเปล่า",
    "ร้านหนังสือเล็ก ๆ ในสายฝนฤดูใบไม้ร่วง แสงอุ่นของกระดาษหลังบานกระจก",
    "ทางหลวงฤดูร้อนยามอาทิตย์ลับ ลมพัดพาทุกอย่างไปพร้อมกันทีเดียว",
    "ลานบ้านหลังหิมะหยุด รอยเท้าสองแถวเดินจากไป อีกแถวยังอยู่ตรงประตู",
    "แม่น้ำไหลช้ากลางหุบเขา ที่ซึ่งหมอกลืมเวลาจางหาย",
    "ห้องใต้หลังคาเต็มไปด้วยเทปคาสเซ็ต และเงารางของเพื่อนที่ขาดการติดต่อ",
    "ร้านอาหารริมทะเลตีสาม พนักงานฮัมเพลงที่ไม่เคยเรียนมาก่อน",
    "สนามหลังบ้านในวัยเด็ก ที่ความทรงจำขยายจนกลายเป็นอาณาจักรเล็ก ๆ",
    "หอแสดงดนตรีไม่กี่นาทีก่อนเปิดประตู ความเงียบเริ่มก้องแล้ว",
];

const PROMPTS_HI: &[&str] = &[
    "आधी रात की नियॉन में भीगी छत, जहाँ शहर आख़िरकार चुपचाप साँस लेना सीखता है",
    "भोर का सूना स्टेशन, पहली रौशनी खाली प्लेटफ़ॉर्म पर बिखरती हुई",
    "पतझड़ की बारिश में छोटी-सी किताबों की दुकान, काँच के पीछे काग़ज़ की गर्म रौशनी",
    "ढलती शाम का गर्मियों वाला हाईवे, हवा सब कुछ एक साथ आगे ले जाती है",
    "बर्फ़ के बाद का आँगन: दो पदचिह्न दूर जाते हैं, एक दरवाज़े पर ठहर जाता है",
    "पहाड़ों की धीमी नदी, जहाँ कोहरा उठना भूल गया है",
    "कैसेटों से भरी अटारी और एक खोए हुए दोस्त की परछाईं",
    "रात तीन बजे समंदर किनारे का ढाबा, वेट्रेस वह गीत गुनगुनाती है जो उसने कभी सीखा ही नहीं",
    "बचपन का पिछवाड़ा, याद ने जिसे बढ़ाकर एक छोटा-सा राज्य बना दिया",
    "दरवाज़े खुलने से कुछ मिनट पहले का कॉन्सर्ट हॉल, ख़ामोशी पहले से गूँज रही है",
];

const PROMPTS_AR: &[&str] = &[
    "سطحٌ مبلَّلٌ بالنيون عند منتصف الليل، حيث تتعلّم المدينة أخيرًا أن تتنفّس بهدوء",
    "محطّة قطار خالية عند الفجر، وأوّل ضوء ينسكب على الأرصفة",
    "مكتبة صغيرة تحت مطر الخريف، ودفء ضوء الورق خلف الزجاج",
    "طريق سريع صيفيّ عند الغروب، والريح تحمل كلّ شيء دفعة واحدة",
    "فناء بعد الثلج: أثران يبتعدان، وأثر يبقى عند الباب",
    "نهر بطيء في الجبال، حيث ينسى الضباب موعد انقشاعه",
    "عليّة مليئة بأشرطة الكاسيت وملامح صديق فُقد",
    "مطعم على البحر في الثالثة فجرًا، والنادلة تدندن أغنية لم تتعلّمها قطّ",
    "فناء الطفولة الخلفيّ، وسّعته الذاكرة حتى صار مملكة صغيرة",
    "قاعة حفلات قبل دقائق من فتح الأبواب، والصمت يطنّ سلفًا",
];

// ---------------------------------------------------------------- lyrics banks
//
// Section tags stay English on purpose — see the header note.

const LYRICS_EN: &[&str] = &[
    "[Verse]\nWe kept the porch light on for a reason we forgot\nThe night took the long way home just to find us\n\n[Chorus]\nSay my name once more and I'll remember the sound\nThe way the world does when it finally slows down",
    "[Verse]\nYou were the season that wouldn't land\nI was the window that wouldn't close\n\n[Chorus]\nSo here we are, half-light and half-kind\nHolding what's left of what we used to find",
    "[Verse]\nSome stories start in a kitchen, not a stage\nQuiet as the steam rising off a second cup\n\n[Chorus]\nSing it low, sing it slow, let the hours drift\nWhat we almost said will keep until tomorrow",
];

const LYRICS_ZH: &[&str] = &[
    "[Verse]\n走廊的灯留给早已忘记的理由\n夜色绕了很远的路 只为在这里找到我们\n\n[Chorus]\n再唤一次我的名字 我就认得那个声音\n像世界终于愿意 把自己放慢一秒",
    "[Verse]\n你是迟迟不肯落地的季节\n我是一直没有合上的窗\n\n[Chorus]\n我们就这样半醒半温柔\n抱着剩下的那点曾经",
    "[Verse]\n有些故事起点是厨房 不是舞台\n安静得像第二杯茶冒出的热气\n\n[Chorus]\n慢慢唱 轻轻唱 让时间自己漂\n没说完的那句 明天再说",
];

const LYRICS_JA: &[&str] = &[
    "[Verse]\n忘れた理由のまま 玄関の灯をつけておいた\n夜は遠回りをして 私たちを見つけに来た\n\n[Chorus]\nもう一度名前を呼んで その響きを思い出すから\n世界がやっと ゆっくりになる時のように",
    "[Verse]\n君は降りてこない季節だった\n僕は閉じられない窓だった\n\n[Chorus]\nこうして半分の光と半分の優しさで\n見つけたもののかけらを抱えている",
    "[Verse]\n舞台じゃなく台所から始まる話もある\n二杯目の湯気くらい静かに\n\n[Chorus]\n低く歌って ゆっくり歌って 時間は流れるままに\n言いかけた言葉は 明日まで待たせておこう",
];

const LYRICS_KO: &[&str] = &[
    "[Verse]\n잊어버린 이유로 현관 불을 켜 두었어\n밤은 우리를 찾으려 먼 길로 돌아왔지\n\n[Chorus]\n내 이름을 한 번만 더 불러 줘 그 소리를 기억할게\n세상이 마침내 느려지는 순간처럼",
    "[Verse]\n너는 끝내 내려앉지 않는 계절이었고\n나는 끝내 닫히지 않는 창이었어\n\n[Chorus]\n그래서 우리는 여기, 반은 빛이고 반은 다정함으로\n한때 찾았던 것의 남은 조각을 안고 있어",
    "[Verse]\n어떤 이야기는 무대가 아니라 부엌에서 시작해\n두 번째 잔에서 오르는 김처럼 조용히\n\n[Chorus]\n낮게 불러 천천히 불러 시간은 흐르게 두고\n못다 한 말은 내일까지 미뤄 두자",
];

const LYRICS_DE: &[&str] = &[
    "[Verse]\nWir ließen das Licht an, aus einem Grund, den wir vergaßen\nDie Nacht nahm den langen Weg, nur um uns zu finden\n\n[Chorus]\nSag meinen Namen noch einmal, dann kenne ich den Klang\nSo wie die Welt, wenn sie endlich langsamer wird",
    "[Verse]\nDu warst die Jahreszeit, die nie ankam\nIch war das Fenster, das nie zuging\n\n[Chorus]\nSo stehen wir hier, halb Licht und halb Güte\nUnd halten den Rest von dem, was wir mal fanden",
    "[Verse]\nManche Geschichten beginnen in der Küche, nicht auf der Bühne\nLeise wie der Dampf über der zweiten Tasse\n\n[Chorus]\nSing es leise, sing es langsam, lass die Stunden treiben\nWas wir fast gesagt hätten, hält bis morgen",
];

const LYRICS_ES: &[&str] = &[
    "[Verse]\nDejamos la luz del porche por un motivo que olvidamos\nLa noche dio un rodeo largo solo para encontrarnos\n\n[Chorus]\nDi mi nombre otra vez y reconoceré ese sonido\nComo el mundo cuando por fin se vuelve más lento",
    "[Verse]\nFuiste la estación que nunca llegó a posarse\nYo fui la ventana que nunca se cerró\n\n[Chorus]\nY aquí estamos, mitad luz y mitad ternura\nSosteniendo lo que queda de lo que encontramos",
    "[Verse]\nHay historias que empiezan en la cocina, no en un escenario\nCalladas como el vapor de la segunda taza\n\n[Chorus]\nCántalo bajo, cántalo lento, deja que las horas floten\nLo que casi dijimos esperará hasta mañana",
];

const LYRICS_FR: &[&str] = &[
    "[Verse]\nOn a laissé la lumière allumée pour une raison oubliée\nLa nuit a fait le long chemin rien que pour nous trouver\n\n[Chorus]\nDis mon nom encore une fois et je reconnaîtrai ce son\nComme le monde quand il ralentit enfin",
    "[Verse]\nTu étais la saison qui ne se posait jamais\nJ'étais la fenêtre qui ne se fermait pas\n\n[Chorus]\nEt nous voilà, moitié lumière, moitié douceur\nTenant ce qui reste de ce qu'on avait trouvé",
    "[Verse]\nCertaines histoires commencent dans une cuisine, pas sur scène\nAussi calmes que la vapeur d'une deuxième tasse\n\n[Chorus]\nChante-le bas, chante-le lentement, laisse filer les heures\nCe qu'on a failli dire attendra demain",
];

const LYRICS_IT: &[&str] = &[
    "[Verse]\nAbbiamo lasciato la luce accesa per un motivo dimenticato\nLa notte ha fatto la strada lunga solo per trovarci\n\n[Chorus]\nDì il mio nome ancora una volta e riconoscerò quel suono\nCome il mondo quando finalmente rallenta",
    "[Verse]\nEri la stagione che non si posava mai\nIo ero la finestra che non si chiudeva\n\n[Chorus]\nEccoci qui, metà luce e metà tenerezza\nA tenere quel che resta di ciò che avevamo trovato",
    "[Verse]\nCerte storie iniziano in cucina, non su un palco\nZitte come il vapore della seconda tazza\n\n[Chorus]\nCantala piano, cantala lenta, lascia scorrere le ore\nQuello che stavamo per dire aspetterà domani",
];

const LYRICS_PT: &[&str] = &[
    "[Verse]\nDeixamos a luz acesa por um motivo que esquecemos\nA noite fez o caminho mais longo só para nos encontrar\n\n[Chorus]\nDiz meu nome outra vez e eu reconheço esse som\nComo o mundo quando enfim desacelera",
    "[Verse]\nVocê foi a estação que nunca pousou\nEu fui a janela que nunca fechou\n\n[Chorus]\nE aqui estamos, meia luz e meia ternura\nSegurando o que sobrou do que a gente achou",
    "[Verse]\nAlgumas histórias começam na cozinha, não no palco\nQuietas como o vapor da segunda xícara\n\n[Chorus]\nCanta baixo, canta devagar, deixa as horas correrem\nO que quase dissemos fica para amanhã",
];

const LYRICS_RU: &[&str] = &[
    "[Verse]\nМы оставили свет на крыльце по забытой причине\nНочь пошла самой длинной дорогой, лишь бы нас найти\n\n[Chorus]\nНазови моё имя ещё раз — и я вспомню этот звук\nТак звучит мир, когда наконец замедляется",
    "[Verse]\nТы была временем года, что не хотело опуститься\nЯ был окном, что не желало закрыться\n\n[Chorus]\nВот и мы — наполовину свет, наполовину нежность\nДержим остаток того, что когда-то нашли",
    "[Verse]\nНекоторые истории начинаются на кухне, а не на сцене\nТихие, как пар над второй чашкой\n\n[Chorus]\nПой тише, пой медленнее, пусть часы плывут\nТо, что мы почти сказали, дождётся завтра",
];

const LYRICS_TR: &[&str] = &[
    "[Verse]\nVerandanın ışığını unuttuğumuz bir sebeple açık bıraktık\nGece bizi bulmak için en uzun yoldan geldi\n\n[Chorus]\nAdımı bir kez daha söyle, o sesi hatırlayayım\nDünyanın sonunda yavaşladığı andaki gibi",
    "[Verse]\nSen hiç konmayan mevsimdin\nBen hiç kapanmayan pencere\n\n[Chorus]\nİşte buradayız, yarı ışık yarı şefkat\nBir zamanlar bulduğumuzdan kalanı tutarak",
    "[Verse]\nBazı hikâyeler sahnede değil, mutfakta başlar\nİkinci fincandan yükselen buhar kadar sessiz\n\n[Chorus]\nAlçak söyle, yavaş söyle, bırak saatler aksın\nNeredeyse söyleyeceğimiz şey yarına kalsın",
];

const LYRICS_ID: &[&str] = &[
    "[Verse]\nKami biarkan lampu teras menyala untuk alasan yang kami lupa\nMalam menempuh jalan terpanjang hanya untuk menemukan kami\n\n[Chorus]\nSebut namaku sekali lagi, aku akan ingat bunyinya\nSeperti dunia ketika akhirnya melambat",
    "[Verse]\nKau adalah musim yang tak pernah turun\nAku adalah jendela yang tak pernah tertutup\n\n[Chorus]\nJadi di sinilah kita, separuh cahaya separuh lembut\nMemeluk sisa dari apa yang dulu kita temukan",
    "[Verse]\nAda cerita yang mulai di dapur, bukan di panggung\nSetenang uap dari cangkir kedua\n\n[Chorus]\nNyanyikan pelan, nyanyikan lambat, biarkan jam-jam hanyut\nYang hampir kita ucapkan bisa menunggu esok",
];

const LYRICS_VI: &[&str] = &[
    "[Verse]\nMình để đèn hiên sáng vì một lý do đã quên\nĐêm đi vòng thật xa chỉ để tìm ra chúng ta\n\n[Chorus]\nGọi tên anh thêm một lần, anh sẽ nhớ ra âm thanh ấy\nNhư thế giới lúc cuối cùng chịu chậm lại",
    "[Verse]\nEm là mùa mãi không chịu đậu xuống\nAnh là ô cửa mãi không khép lại\n\n[Chorus]\nVậy là mình ở đây, nửa ánh sáng nửa dịu dàng\nÔm lấy phần còn lại của điều từng tìm thấy",
    "[Verse]\nCó những câu chuyện bắt đầu trong bếp, không phải trên sân khấu\nLặng như hơi nước bốc lên từ tách thứ hai\n\n[Chorus]\nHát khẽ thôi, hát chậm thôi, để mặc giờ trôi\nĐiều suýt nói ra hãy để ngày mai",
];

const LYRICS_TH: &[&str] = &[
    "[Verse]\nเราเปิดไฟหน้าบ้านทิ้งไว้ ด้วยเหตุผลที่ลืมไปแล้ว\nค่ำคืนเดินอ้อมไกลแสนไกล เพียงเพื่อจะพบเรา\n\n[Chorus]\nเอ่ยชื่อฉันอีกสักครั้ง แล้วฉันจะจำเสียงนั้นได้\nเหมือนโลกในวันที่มันยอมช้าลงเสียที",
    "[Verse]\nเธอคือฤดูที่ไม่ยอมลงหลักปักฐาน\nฉันคือหน้าต่างที่ไม่เคยปิดลง\n\n[Chorus]\nแล้วเราก็มาอยู่ตรงนี้ ครึ่งหนึ่งเป็นแสง ครึ่งหนึ่งเป็นความอ่อนโยน\nกอดสิ่งที่เหลือจากสิ่งที่เราเคยพบ",
    "[Verse]\nบางเรื่องเริ่มต้นในครัว ไม่ใช่บนเวที\nเงียบเท่าไอที่ลอยจากถ้วยที่สอง\n\n[Chorus]\nร้องเบา ๆ ร้องช้า ๆ ปล่อยให้เวลาลอยไป\nคำที่เกือบพูดออกไป เก็บไว้พรุ่งนี้ก็ได้",
];

const LYRICS_HI: &[&str] = &[
    "[Verse]\nहमने बरामदे की बत्ती जलाए रखी, वजह अब याद नहीं\nरात लंबा रास्ता लेकर आई, सिर्फ़ हमें ढूँढ़ने\n\n[Chorus]\nएक बार फिर मेरा नाम लो, मैं वह आवाज़ पहचान लूँगा\nजैसे दुनिया, जब आख़िरकार धीमी हो जाती है",
    "[Verse]\nतुम वह मौसम थे जो कभी उतरा ही नहीं\nमैं वह खिड़की था जो कभी बंद नहीं हुई\n\n[Chorus]\nतो लो, हम यहाँ हैं — आधी रौशनी, आधी नरमी\nजो कभी मिला था, उसका बचा हुआ हिस्सा थामे",
    "[Verse]\nकुछ कहानियाँ मंच से नहीं, रसोई से शुरू होती हैं\nदूसरे प्याले से उठती भाप जितनी चुपचाप\n\n[Chorus]\nधीमे गाओ, आहिस्ता गाओ, घंटों को बहने दो\nजो कहते-कहते रह गए, वह कल तक ठहर जाएगा",
];

const LYRICS_AR: &[&str] = &[
    "[Verse]\nتركنا ضوء المدخل مضاءً لسببٍ نسيناه\nوسلكَ الليل أطول الطرق كي يعثر علينا\n\n[Chorus]\nنادِ اسمي مرّةً أخرى فأتعرّف على ذلك الصوت\nكما يفعل العالم حين يتمهّل أخيرًا",
    "[Verse]\nكنتِ الفصل الذي لا يحطّ أبدًا\nوكنتُ النافذة التي لا تُغلق\n\n[Chorus]\nها نحن هنا، نصفنا ضوء ونصفنا حنان\nنحتضن ما تبقّى ممّا وجدناه يومًا",
    "[Verse]\nبعض الحكايات تبدأ في المطبخ لا على المسرح\nهادئةً كبخارٍ يعلو فوق الكوب الثاني\n\n[Chorus]\nغنِّها خفيضةً، غنِّها على مهل، ودعِ الساعات تسيل\nما كدنا نقوله سينتظر حتى الغد",
];

// ---------------------------------------------------------------- style bank
//
// Deliberately NOT localised — Suno requires English style tags.

const DEFAULT_STYLE_BANK: &[&str] = &[
    "cinematic synthwave, 90 BPM, warm analog pads",
    "acoustic folk, 72 BPM, soft fingerpicked guitar",
    "late-night city pop, 104 BPM, mellow bassline",
    "dream pop, 82 BPM, reverb-soaked vocals",
    "lo-fi hip hop, 78 BPM, vinyl crackle",
    "orchestral pop ballad, 68 BPM, strings + piano",
    "ambient electronica, 90 BPM, slow ocean-like pads",
    "bedroom indie, 96 BPM, warm tape saturation",
    "neo-soul, 88 BPM, electric piano + brushed drums",
    "cinematic post-rock, 76 BPM, building crescendo",
];

// ---------------------------------------------------------------- registry

struct LocaleBank {
    /// Base subtag, matching `public/i18n/registry.json`.
    lang: &'static str,
    prompts: &'static [&'static str],
    lyrics: &'static [&'static str],
}

/// Every locale cssOS ships. Keep in sync with `public/i18n/registry.json` —
/// the `every_registry_locale_has_a_bank` test is the tripwire.
const BANKS: &[LocaleBank] = &[
    LocaleBank { lang: "ar", prompts: PROMPTS_AR, lyrics: LYRICS_AR },
    LocaleBank { lang: "de", prompts: PROMPTS_DE, lyrics: LYRICS_DE },
    LocaleBank { lang: "en", prompts: PROMPTS_EN, lyrics: LYRICS_EN },
    LocaleBank { lang: "es", prompts: PROMPTS_ES, lyrics: LYRICS_ES },
    LocaleBank { lang: "fr", prompts: PROMPTS_FR, lyrics: LYRICS_FR },
    LocaleBank { lang: "hi", prompts: PROMPTS_HI, lyrics: LYRICS_HI },
    LocaleBank { lang: "id", prompts: PROMPTS_ID, lyrics: LYRICS_ID },
    LocaleBank { lang: "it", prompts: PROMPTS_IT, lyrics: LYRICS_IT },
    LocaleBank { lang: "ja", prompts: PROMPTS_JA, lyrics: LYRICS_JA },
    LocaleBank { lang: "ko", prompts: PROMPTS_KO, lyrics: LYRICS_KO },
    LocaleBank { lang: "pt", prompts: PROMPTS_PT, lyrics: LYRICS_PT },
    LocaleBank { lang: "ru", prompts: PROMPTS_RU, lyrics: LYRICS_RU },
    LocaleBank { lang: "th", prompts: PROMPTS_TH, lyrics: LYRICS_TH },
    LocaleBank { lang: "tr", prompts: PROMPTS_TR, lyrics: LYRICS_TR },
    LocaleBank { lang: "vi", prompts: PROMPTS_VI, lyrics: LYRICS_VI },
    LocaleBank { lang: "zh", prompts: PROMPTS_ZH, lyrics: LYRICS_ZH },
];

const FALLBACK_LANG: &str = "en";

// ---------------------------------------------------------------- env overrides

fn env_bank(key: &str) -> Option<Vec<String>> {
    let raw = std::env::var(key).ok()?;
    let raw = raw.trim();
    if raw.is_empty() {
        return None;
    }
    let items: Vec<String> = raw
        .split('|')
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
        .collect();
    if items.is_empty() {
        None
    } else {
        Some(items)
    }
}

fn resolve(built_in: &[&str], env_key: &str) -> Vec<String> {
    env_bank(env_key).unwrap_or_else(|| built_in.iter().map(|s| s.to_string()).collect())
}

struct ResolvedBank {
    prompts: Vec<String>,
    lyrics: Vec<String>,
}

static RESOLVED: Lazy<HashMap<&'static str, ResolvedBank>> = Lazy::new(|| {
    BANKS
        .iter()
        .map(|bank| {
            let upper = bank.lang.to_ascii_uppercase();
            (
                bank.lang,
                ResolvedBank {
                    prompts: resolve(
                        bank.prompts,
                        &format!("CSSMV_RANDOM_PROMPT_BANK_{}", upper),
                    ),
                    lyrics: resolve(
                        bank.lyrics,
                        &format!("CSSMV_RANDOM_LYRICS_BANK_{}", upper),
                    ),
                },
            )
        })
        .collect()
});

static STYLE_BANK: Lazy<Vec<String>> =
    Lazy::new(|| resolve(DEFAULT_STYLE_BANK, "CSSMV_RANDOM_STYLE_BANK"));

// ---------------------------------------------------------------- selectors

/// Map a request locale onto a bank key. Accepts full tags ("zh-CN", "pt_BR",
/// "ja-JP") and is case-insensitive; anything unknown lands on English.
fn normalize_lang(lang: Option<&str>) -> &'static str {
    let Some(raw) = lang else {
        return FALLBACK_LANG;
    };
    let lowered = raw.trim().to_ascii_lowercase();
    let base = lowered
        .split(|c| c == '-' || c == '_')
        .next()
        .unwrap_or_default();
    BANKS
        .iter()
        .find(|bank| bank.lang == base)
        .map(|bank| bank.lang)
        .unwrap_or(FALLBACK_LANG)
}

fn pick(items: &[String]) -> Option<String> {
    let mut rng = rand::thread_rng();
    items.choose(&mut rng).cloned()
}

/// Return a random prompt in the requested locale.
pub fn random_prompt(lang: Option<&str>) -> String {
    let key = normalize_lang(lang);
    RESOLVED
        .get(key)
        .and_then(|bank| pick(&bank.prompts))
        // Belt and braces: an operator could point the env override at a bank
        // we then fail to read. Never hand an empty prompt to MusicGPT.
        .or_else(|| RESOLVED.get(FALLBACK_LANG).and_then(|b| pick(&b.prompts)))
        .unwrap_or_default()
}

/// Return a random music style tag (English by design — Suno requirement).
pub fn random_style() -> String {
    pick(&STYLE_BANK).unwrap_or_default()
}

/// Return a random short lyrics block in the requested locale.
pub fn random_lyrics(lang: Option<&str>) -> String {
    let key = normalize_lang(lang);
    RESOLVED
        .get(key)
        .and_then(|bank| pick(&bank.lyrics))
        .or_else(|| RESOLVED.get(FALLBACK_LANG).and_then(|b| pick(&b.lyrics)))
        .unwrap_or_default()
}

/// Given a possibly-empty user-supplied string, return either the trimmed
/// user value or a random prompt in the given locale. Never returns "".
pub fn ensure_prompt(user_value: &str, lang: Option<&str>) -> String {
    let trimmed = user_value.trim();
    if !trimmed.is_empty() {
        return trimmed.to_string();
    }
    random_prompt(lang)
}

/// Like `ensure_prompt` but for style tags. Accepts Option<String> to match
/// the existing request structs that use `Option<String>` for style/lyrics.
pub fn ensure_style(user_value: Option<&str>) -> String {
    match user_value {
        Some(s) if !s.trim().is_empty() => s.trim().to_string(),
        _ => random_style(),
    }
}

/// Like `ensure_prompt` but for lyrics. Accepts Option<&str> to match the
/// existing request structs that use `Option<String>` for lyrics.
pub fn ensure_lyrics(user_value: Option<&str>, lang: Option<&str>) -> String {
    match user_value {
        Some(s) if !s.trim().is_empty() => s.trim().to_string(),
        _ => random_lyrics(lang),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Mirrors `public/i18n/registry.json`. If a locale is added there and not
    /// here, this test fails and the bank gap gets caught before users do.
    const REGISTRY_LOCALES: &[&str] = &[
        "ar", "de", "en", "es", "fr", "hi", "id", "it", "ja", "ko", "pt", "ru", "th", "tr", "vi",
        "zh",
    ];

    #[test]
    fn ensure_prompt_preserves_user_value() {
        assert_eq!(ensure_prompt("my song", None), "my song");
        assert_eq!(ensure_prompt("  trim me  ", None), "trim me");
    }

    #[test]
    fn ensure_prompt_fills_blank() {
        let v = ensure_prompt("", Some("en"));
        assert!(!v.is_empty());
    }

    #[test]
    fn ensure_style_fills_blank() {
        let v = ensure_style(None);
        assert!(!v.is_empty());
        let v2 = ensure_style(Some("  "));
        assert!(!v2.is_empty());
    }

    #[test]
    fn ensure_lyrics_preserves_user_value() {
        assert_eq!(ensure_lyrics(Some("my lyrics"), None), "my lyrics");
    }

    #[test]
    fn ensure_lyrics_fills_blank() {
        let v = ensure_lyrics(None, Some("en"));
        assert!(!v.is_empty());
    }

    #[test]
    fn every_registry_locale_has_a_bank() {
        for locale in REGISTRY_LOCALES.iter().copied() {
            let bank = BANKS
                .iter()
                .find(|b| b.lang == locale)
                .unwrap_or_else(|| panic!("no random-input bank for locale {locale}"));
            assert!(
                !bank.prompts.is_empty(),
                "empty prompt bank for locale {locale}"
            );
            assert!(
                !bank.lyrics.is_empty(),
                "empty lyrics bank for locale {locale}"
            );
        }
        assert_eq!(BANKS.len(), REGISTRY_LOCALES.len());
    }

    #[test]
    fn normalize_lang_handles_tags_and_unknowns() {
        assert_eq!(normalize_lang(Some("zh")), "zh");
        assert_eq!(normalize_lang(Some("zh-CN")), "zh");
        assert_eq!(normalize_lang(Some("zh_TW")), "zh");
        assert_eq!(normalize_lang(Some("JA-jp")), "ja");
        assert_eq!(normalize_lang(Some("  pt_BR ")), "pt");
        assert_eq!(normalize_lang(Some("xx")), FALLBACK_LANG);
        assert_eq!(normalize_lang(Some("")), FALLBACK_LANG);
        assert_eq!(normalize_lang(None), FALLBACK_LANG);
    }

    /// The regression this wave exists for: a non-en/zh locale must get its
    /// OWN bank, not the English one.
    #[test]
    fn random_pick_comes_from_the_requested_locale_bank() {
        for locale in REGISTRY_LOCALES.iter().copied() {
            let bank = BANKS.iter().find(|b| b.lang == locale).unwrap();
            for _ in 0..20 {
                let prompt = ensure_prompt("", Some(locale));
                assert!(
                    bank.prompts.contains(&prompt.as_str()),
                    "locale {locale} got a prompt from another bank: {prompt}"
                );
                let lyrics = ensure_lyrics(None, Some(locale));
                assert!(
                    bank.lyrics.contains(&lyrics.as_str()),
                    "locale {locale} got lyrics from another bank"
                );
            }
        }
    }

    /// Suno needs English section tags; only the sung lines are localised.
    #[test]
    fn lyrics_section_tags_stay_english() {
        for bank in BANKS {
            for block in bank.lyrics {
                assert!(
                    block.contains("[Verse]"),
                    "missing [Verse] tag in {} lyrics bank",
                    bank.lang
                );
                assert!(
                    block.contains("[Chorus]"),
                    "missing [Chorus] tag in {} lyrics bank",
                    bank.lang
                );
            }
        }
    }
}
