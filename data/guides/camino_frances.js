/* 산티아고 순례길 — 프랑스길(Camino Francés) 안내 데이터
   거리는 안내서마다 조금씩 달라 '약' 값이다(생장 → 산티아고 약 770~800km, 흔히 780km).
   toS = 산티아고 대성당까지 남은 거리(km, 약), alt = 고도(m, 약). 좌표는 마을 중심 기준(대략). */
window.TP_GUIDES = window.TP_GUIDES || {};
window.TP_GUIDES.camino_frances = {
  id: 'camino_frances',
  title: '산티아고 순례길 · 프랑스길',
  short: '프랑스길',
  color: '#b45309',
  total: 780,
  overview: {
    lead: '프랑스 국경 마을 생장피에드포르에서 피레네산맥을 넘어 스페인 북부를 동→서로 가로질러 산티아고 데 콤포스텔라 대성당까지 가는 약 780km의 길. 산티아고 순례길 중 가장 유명하고 사람이 가장 많으며, 길 표시(노란 화살표·조개 표지)와 숙소·식당이 가장 잘 갖춰져 있다. 1993년 유네스코 세계유산.',
    facts: [
      ['전체 거리', '약 780km (생장 → 산티아고)'],
      ['완주 기간', '보통 30~35일 · 하루 20~25km'],
      ['지나는 지방', '나바라 → 라 리오하 → 카스티야 이 레온 → 갈리시아'],
      ['큰 도시', '팜플로나 · 로그로뇨 · 부르고스 · 레온 (+ 아스토르가 · 폰페라다)'],
      ['가장 높은 곳', '피레네 레푀데르 고개 약 1,430m · 크루스 데 페로 약 1,500m'],
      ['힘든 구간', '생장→론세스바예스(피레네), 라바날→폰페라다(레온산맥), 비야프랑카→오 세브레이로(오르막)']
    ],
    compostela: [
      '완주 증명서(콤포스텔라)는 대성당 옆 순례자 사무소에서 받는다. 순례자 여권(크레덴시알)에 매일 도장(세요)을 찍어 걸은 길을 증명한다.',
      '오랫동안 기준은 "산티아고까지 마지막 100km 이상을 걸어서"였다. 프랑스길에서는 사리아(약 115km 전)가 그 기준점이라 출발객이 가장 많다.',
      '2025년부터 "길 위 아무 곳에서나 연속 100km + 산티아고로 들어가는 마지막 구간은 반드시 걸어서"로 완화됐다는 보도·순례자 증언이 있다. 아직 공식 영어 안내가 분명하지 않으니 출발 전에 순례자 사무소 기준을 꼭 다시 확인할 것.',
      '도장은 최소 하루 2개(특히 증명에 쓰는 100km 구간). 숙소·성당·카페에서 받을 수 있다.'
    ],
    spring: [
      '봄(4~5월)은 걷기 좋은 계절로 꼽힌다. 들판이 초록이고 꽃이 많다. 5월은 생장 출발이 가장 많은 달이라 붐빌 수 있다.',
      '날씨 변화가 크다: 메세타는 아침에 춥고, 4월엔 부르고스·오 세브레이로에 눈이 오는 해도 있다. 갈리시아는 비가 잦다 → 겹쳐 입는 옷과 비옷 필수.',
      '부활절 연휴(스페인 성주간) 직후는 사람이 줄어드는 편. 2028년 부활절 날짜를 보고 일정을 잡으면 좋다.'
    ],
    seven: [
      ['A. 사리아 → 산티아고 (약 115km · 5~6일)', '가장 대표적인 "마지막 100km". 하루 20~29km. 남는 1~2일은 도시 여행이나 피스테라(땅끝) 버스 여행에. 사람이 가장 많은 구간.'],
      ['B. 오 세브레이로 → 산티아고 (약 155km · 7일)', '산 위 마을 오 세브레이로에서 시작해 갈리시아로 내려오는 길. 첫날 산 풍경 + 사리아 이후 구간까지. 7일 걷기에 잘 맞는 거리(하루 평균 약 22km).'],
      ['C. 폰페라다 → 산티아고 (약 205km · 8~9일)', '비에르소 포도밭과 오 세브레이로 오르막 포함. 7일이면 하루 약 29km라 빡빡함 — 중간 버스 이용을 고려해야 함.']
    ],
    access: [
      '마드리드 → 사리아: 기차로 약 4시간 안팎(직행·환승편). 마드리드 → 폰페라다·레온도 기차가 다닌다.',
      '사리아 → 산티아고 기차 약 2시간대. 산티아고는 공항·기차역이 있어 마드리드나 다른 도시로 돌아가기 쉽다.',
      '남는 3일 후보: 마드리드(프라도 미술관·왕궁), 산티아고 구시가(도착 다음 날 순례자 미사), 레온·부르고스(대성당), 피스테라·무시아(대서양 땅끝), 포르투(가까운 포르투갈 도시).'
    ],
    links: [
      ['순례자 사무소 (공식)', 'https://oficinadelperegrino.com/'],
      ['구간별 숙소·거리 (Gronze, 스페인어)', 'https://www.gronze.com/camino-frances'],
      ['순례자 포럼 (영어)', 'https://www.caminodesantiago.me/community/'],
      ['스페인 기차 (Renfe)', 'https://www.renfe.com/']
    ]
  },
  // 지역 구간 (지도에서 색 띠로 구분)
  sections: [
    { id: 's1', name: '피레네 넘기', range: '생장 → 팜플로나', km: 68, days: '3일', region: '나바라', color: '#7c3aed',
      text: '첫날 피레네산맥을 넘는 가장 힘든 오르막(약 1,400m 고개). 너도밤나무 숲과 바스크 마을을 지나 팜플로나로.', food: '바스크 핀초스, 양고기' },
    { id: 's2', name: '나바라 포도밭', range: '팜플로나 → 로그로뇨', km: 92, days: '4일', region: '나바라 · 라 리오하', color: '#be185d',
      text: '용서의 언덕(알토 델 페르돈), 왕비의 다리, 와인 샘(이라체)을 지나는 구릉지. 중세 다리와 성곽 마을이 많다.', food: '나바라 아스파라거스, 와인' },
    { id: 's3', name: '리오하 와인 → 부르고스', range: '로그로뇨 → 부르고스', km: 120, days: '5일', region: '라 리오하 · 카스티야 이 레온', color: '#b91c1c',
      text: '리오하 와인 산지의 포도밭과 붉은 흙길. 오카산(몬테스 데 오카) 숲을 넘어 고딕 대성당의 도시 부르고스로.', food: '로그로뇨 라우렐 거리 타파스' },
    { id: 's4', name: '메세타 (고원 평야)', range: '부르고스 → 레온', km: 180, days: '7~8일', region: '카스티야 이 레온', color: '#ca8a04',
      text: '해발 800m 안팎의 끝없는 밀밭 고원. 그늘이 거의 없고 마을 간격이 길다. "생각하는 길"로 불리며, 지루하다는 사람과 가장 좋았다는 사람이 갈린다.', food: '카스티야 수프, 모르시야(순대)' },
    { id: 's5', name: '레온산맥 · 비에르소', range: '레온 → 폰페라다', km: 100, days: '4일', region: '카스티야 이 레온', color: '#0369a1',
      text: '가우디 건물이 있는 아스토르가를 지나 산으로 올라 철 십자가(크루스 데 페로)에 돌을 내려놓는다. 가파른 내리막 끝에 템플기사단 성의 도시 폰페라다.', food: '아스토르가 코시도 마라가토' },
    { id: 's6', name: '비에르소 → 갈리시아 산', range: '폰페라다 → 사리아', km: 90, days: '4일', region: '카스티야 이 레온 · 갈리시아', color: '#15803d',
      text: '비에르소 포도밭 → 비야프랑카 → 오 세브레이로까지 긴 오르막(갈리시아 입구, 약 1,300m). 이후 초록 언덕과 돌담 마을로 내려간다.', food: '비에르소 와인, 갈리시아 치즈' },
    { id: 's7', name: '마지막 100km', range: '사리아 → 산티아고', km: 115, days: '5~6일', region: '갈리시아', color: '#0f766e',
      text: '초록 언덕·참나무·유칼립투스 숲, 돌로 지은 곡식 창고(오레오). 순례자가 가장 많고 카페·숙소가 촘촘하다. 비가 잦다.', food: '멜리데 문어(풀포), 산티아고 케이크' }
  ],
  // 주요 기점 (서→동이 아니라 걷는 순서: 동→서)
  hubs: [
    { id: 'sjpp', photo: 'Saint-Jean-Pied-de-Port', name: '생장피에드포르', orig: 'Saint-Jean-Pied-de-Port', lat: 43.1631, lng: -1.2376, toS: 780, alt: 180, section: 's1', kind: 'start',
      desc: '프랑스 바스크 지방의 성곽 마을. 전통적인 프랑스길 출발점으로, 순례자 사무소에서 여권(크레덴시알)을 받고 출발한다.',
      points: ['다음 날 피레네를 넘는 길: 나폴레옹 길(경치, 높음) / 발카를로스 길(낮음, 악천후 때)', '파리·바욘에서 기차로 접근'] },
    { id: 'ronc', photo: 'Roncesvalles colegiata', name: '론세스바예스', orig: 'Roncesvalles / Orreaga', lat: 43.0094, lng: -1.3195, toS: 755, alt: 950, section: 's1', kind: 'town',
      desc: '피레네를 넘어 처음 닿는 스페인 마을. 오래된 수도원과 큰 순례자 숙소, 저녁 순례자 미사가 유명하다.',
      points: ['생장에서 약 25km, 첫날이 전체에서 가장 힘든 날', '"산티아고 790km" 표지판 사진 명소'] },
    { id: 'pamp', photo: 'Pamplona casco antiguo', name: '팜플로나', orig: 'Pamplona / Iruña', lat: 42.8169, lng: -1.6432, toS: 712, alt: 450, section: 's1', kind: 'city',
      desc: '나바라의 주도. 7월 산 페르민 축제(소몰이)로 유명한 성곽 도시. 첫 번째 큰 도시라 쉬어 가기 좋다.',
      points: ['헤밍웨이가 사랑한 카스티요 광장 카페', '공항·기차역 있음 → 여기서 시작하는 순례자도 많다'] },
    { id: 'perdon', photo: 'Alto del Perdón', name: '용서의 언덕', orig: 'Alto del Perdón', lat: 42.7378, lng: -1.7353, toS: 697, alt: 780, section: 's2', kind: 'mark',
      desc: '풍력 발전기가 늘어선 언덕 위 철제 순례자 조형물. 지나온 팜플로나와 앞으로 갈 평야가 한눈에 보인다.', points: ['"바람의 길과 별의 길이 만나는 곳" 문구'] },
    { id: 'preina', photo: 'Puente la Reina puente', name: '푸엔테 라 레이나', orig: 'Puente la Reina', lat: 42.6720, lng: -1.8146, toS: 688, alt: 346, section: 's2', kind: 'town',
      desc: '11세기 왕비가 놓은 6개 아치의 로마네스크 다리가 상징. 아라곤 쪽에서 오는 길과 여기서 합쳐진다.', points: ['다리 너머로 보는 아침 풍경'] },
    { id: 'estella', photo: 'Estella Lizarra', name: '에스테야', orig: 'Estella / Lizarra', lat: 42.6714, lng: -2.0322, toS: 665, alt: 420, section: 's2', kind: 'town',
      desc: '"나바라의 톨레도"라 불리던 중세 상업 도시. 바로 다음 마을 이라체 수도원 앞에는 순례자용 와인 샘이 있다.', points: ['이라체 와인 샘 (물과 와인 꼭지)'] },
    { id: 'logrono', photo: 'Logroño', name: '로그로뇨', orig: 'Logroño', lat: 42.4650, lng: -2.4456, toS: 618, alt: 384, section: 's3', kind: 'city',
      desc: '라 리오하 와인 지방의 중심 도시. 저녁이면 라우렐 거리 일대 타파스 바들이 붐빈다.', points: ['타파스 골목 순례 (바마다 대표 메뉴 하나씩)', '에브로강 돌다리로 입성'] },
    { id: 'sdomingo', photo: 'Santo Domingo de la Calzada catedral', name: '산토 도밍고 데 라 칼사다', orig: 'Santo Domingo de la Calzada', lat: 42.4405, lng: -2.9531, toS: 570, alt: 640, section: 's3', kind: 'town',
      desc: '순례자를 돕던 성인 도밍고의 도시. 대성당 안에 살아 있는 닭이 사는 "닭의 기적" 전설로 유명하다.', points: ['대성당의 닭장'] },
    { id: 'burgos', photo: 'Catedral de Burgos', name: '부르고스', orig: 'Burgos', lat: 42.3409, lng: -3.7041, toS: 490, alt: 860, section: 's3', kind: 'city',
      desc: '스페인 고딕의 걸작 부르고스 대성당(세계유산)의 도시. 영웅 엘 시드의 고향. 여기서부터 메세타 고원이 시작된다.', points: ['대성당 내부 관람(시간 넉넉히)', '기차로 마드리드와 연결'] },
    { id: 'castro', photo: 'Castrojeriz', name: '카스트로헤리스', orig: 'Castrojeriz', lat: 42.2883, lng: -4.1386, toS: 450, alt: 808, section: 's4', kind: 'town',
      desc: '언덕 위 성터 아래로 길게 늘어선 마을. 산 안톤 수도원 폐허의 아치 아래로 길이 지난다.', points: ['모스텔라레스 언덕 오르막과 메세타 전망'] },
    { id: 'fromista', photo: 'San Martín de Frómista', name: '프로미스타', orig: 'Frómista', lat: 42.2667, lng: -4.4053, toS: 425, alt: 780, section: 's4', kind: 'town',
      desc: '카스티야 운하 옆 마을. 로마네스크 건축의 교과서로 꼽히는 산 마르틴 성당이 있다.', points: ['운하 수문 위를 건너는 길'] },
    { id: 'carrion', photo: 'Carrión de los Condes', name: '카리온 데 로스 콘데스', orig: 'Carrión de los Condes', lat: 42.3383, lng: -4.6036, toS: 405, alt: 840, section: 's4', kind: 'town',
      desc: '메세타 한가운데 쉬어 가는 마을. 다음 구간은 마을 없이 17km 가량 곧은 길이 이어지므로 물·간식을 챙긴다.', points: ['다음 날: 칼사다 로마나(로마 길) 직선 구간'] },
    { id: 'sahagun', photo: 'Sahagún iglesia San Tirso', name: '사아군', orig: 'Sahagún', lat: 42.3711, lng: -5.0297, toS: 365, alt: 816, section: 's4', kind: 'town',
      desc: '벽돌로 지은 무데하르 양식 성당들이 특징. 전체 길의 대략 절반 지점으로 "중간 증명서"를 주기도 한다.', points: ['기차역 있음 (메세타 일부를 건너뛸 때)'] },
    { id: 'leon', photo: 'Catedral de León', name: '레온', orig: 'León', lat: 42.5987, lng: -5.5671, toS: 310, alt: 840, section: 's4', kind: 'city',
      desc: '스테인드글라스가 압도적인 레온 대성당, 왕들의 묘가 있는 산 이시도로, 가우디의 카사 보티네스. 휴식일을 많이 잡는 아름다운 도시.', points: ['대성당 스테인드글라스 (오후 빛)', '구시가 바리오 우메도 타파스', '기차로 마드리드와 연결'] },
    { id: 'astorga', photo: 'Palacio Episcopal de Astorga', name: '아스토르가', orig: 'Astorga', lat: 42.4588, lng: -6.0563, toS: 260, alt: 870, section: 's5', kind: 'town',
      desc: '로마 시대 성벽 도시. 가우디가 설계한 주교관과 대성당이 나란히 있다. 초콜릿과 마라가토 요리가 유명.', points: ['가우디 주교관', '코시도 마라가토(고기부터 먹는 스튜)'] },
    { id: 'cruz', photo: 'Cruz de Ferro', name: '철 십자가', orig: 'Cruz de Ferro', lat: 42.4886, lng: -6.3628, toS: 230, alt: 1500, section: 's5', kind: 'mark',
      desc: '길에서 가장 높은 곳 근처의 나무 기둥 위 철 십자가. 집에서 가져온 돌을 내려놓으며 마음의 짐을 내려놓는 의식으로 유명하다.', points: ['고향의 돌을 하나 챙겨 가기', '이후 몰리나세카까지 가파른 내리막(무릎 주의)'] },
    { id: 'ponf', photo: 'Castillo de los Templarios Ponferrada', name: '폰페라다', orig: 'Ponferrada', lat: 42.5466, lng: -6.5962, toS: 205, alt: 540, section: 's5', kind: 'city',
      desc: '템플기사단의 성채가 상징인 비에르소 지방 중심 도시. 기차역이 있어 여기서 시작하는 사람도 많다.', points: ['템플기사단 성', '마드리드·레온에서 기차'] },
    { id: 'villaf', photo: 'Villafranca del Bierzo', name: '비야프랑카 델 비에르소', orig: 'Villafranca del Bierzo', lat: 42.6066, lng: -6.8107, toS: 185, alt: 510, section: 's6', kind: 'town',
      desc: '포도밭 계곡의 아담한 마을. 아파서 더 갈 수 없던 순례자가 여기 성당의 "용서의 문"을 지나면 순례를 마친 것으로 인정받았다고 한다.', points: ['다음 날: 오 세브레이로까지 긴 오르막'] },
    { id: 'cebreiro', photo: 'O Cebreiro palloza', name: '오 세브레이로', orig: 'O Cebreiro', lat: 42.7077, lng: -7.0424, toS: 155, alt: 1300, section: 's6', kind: 'town',
      desc: '갈리시아 땅에 들어서자마자 만나는 산꼭대기 마을. 켈트식 둥근 초가집(파요사)과 9세기 성당, 탁 트인 산 전망. 안개가 잦다.', points: ['갈리시아 경계비 · 이후 산티아고까지 0.5km마다 거리 표지석', '7일 일정 B안의 출발점'] },
    { id: 'triac', photo: 'Triacastela', name: '트리아카스테라', orig: 'Triacastela', lat: 42.7556, lng: -7.2394, toS: 133, alt: 665, section: 's6', kind: 'town',
      desc: '오 세브레이로에서 긴 내리막 끝의 마을. 다음 날 거대한 사모스 수도원을 지나는 길과 짧은 산길(산 실), 두 갈래 중 고른다.', points: ['사모스 수도원 경유(약 6km 더 김)'] },
    { id: 'sarria', photo: 'Sarria Lugo', name: '사리아', orig: 'Sarria', lat: 42.7808, lng: -7.4142, toS: 115, alt: 450, section: 's7', kind: 'city',
      desc: '"마지막 100km"가 시작되는 마을. 기차역이 있어 여기서 출발하는 순례자가 가장 많고, 여기서부터 길이 확 붐빈다.', points: ['마드리드에서 기차 약 4시간', '7일 일정 A안의 출발점'] },
    { id: 'porto', photo: 'Portomarín', name: '포르토마린', orig: 'Portomarín', lat: 42.8075, lng: -7.6158, toS: 92, alt: 390, section: 's7', kind: 'town',
      desc: '댐 건설로 마을이 물에 잠기자 성당을 돌 하나하나 옮겨 언덕 위에 다시 지은 마을. 높은 다리로 저수지를 건너 들어간다.', points: ['사리아에서 약 22km'] },
    { id: 'palas', photo: 'Palas de Rei', name: '팔라스 데 레이', orig: 'Palas de Rei', lat: 42.8733, lng: -7.8689, toS: 68, alt: 565, section: 's7', kind: 'town',
      desc: '작은 시골 도시. 이 근처 구간은 숲길과 작은 마을이 계속 이어진다.', points: ['포르토마린에서 약 25km'] },
    { id: 'melide', photo: 'Melide', name: '멜리데', orig: 'Melide', lat: 42.9139, lng: -8.0153, toS: 53, alt: 450, section: 's7', kind: 'town',
      desc: '북쪽길(프리미티보)과 만나는 마을. 삶은 문어에 올리브유·파프리카를 뿌린 "풀포 아 페이라"의 성지.', points: ['풀페리아(문어집)에서 문어 + 갈리시아 와인'] },
    { id: 'arzua', photo: 'Arzúa', name: '아르수아', orig: 'Arzúa', lat: 42.9268, lng: -8.1636, toS: 39, alt: 390, section: 's7', kind: 'town',
      desc: '갈리시아 치즈(아르수아-우요아)로 유명한 마을. 북쪽길(노르테)과 여기서 합쳐진다.', points: ['치즈 가게'] },
    { id: 'pedrouzo', photo: 'O Pedrouzo', name: '오 페드로우소', orig: 'O Pedrouzo (Arca)', lat: 42.9047, lng: -8.3631, toS: 20, alt: 280, section: 's7', kind: 'town',
      desc: '산티아고 전 마지막 숙박지로 가장 많이 묵는 곳. 다음 날 약 20km를 걸어 점심 무렵 대성당에 도착하는 일정이 일반적.', points: ['다음 날 몬테 도 고소(기쁨의 언덕)에서 대성당 첨탑이 처음 보인다'] },
    { id: 'santiago', photo: 'Catedral de Santiago de Compostela Obradoiro', name: '산티아고 데 콤포스텔라', orig: 'Santiago de Compostela', lat: 42.8806, lng: -8.5446, toS: 0, alt: 260, section: 's7', kind: 'end',
      desc: '성 야고보의 무덤 위에 세운 대성당의 도시이자 순례의 끝. 오브라도이로 광장에서 대성당을 바라보며 도착을 마무리한다.', points: ['순례자 사무소에서 콤포스텔라 받기', '대성당 순례자 미사 (향로 보타푸메이로는 특정일에만)', '구시가는 세계유산 · 공항/기차역으로 귀가'] }
  ]
};
