export const CENTER = { lon: 118.355, lat: 31.3525 };
const M_PER_LON = 111320 * Math.cos((CENTER.lat * Math.PI) / 180);
const M_PER_LAT = 110540;

export function project(lon, lat) {
  return [(lon - CENTER.lon) * M_PER_LON, -(lat - CENTER.lat) * M_PER_LAT];
}

export const TIME_PRESETS = [
  { id: 'dawn', label: '清晨', time: '06:10', hour: 6.1 + 10 / 60, hint: '江雾初散' },
  { id: 'noon', label: '正午', time: '12:30', hour: 12.5, hint: '大江流日' },
  { id: 'dusk', label: '黄昏', time: '18:10', hour: 18 + 10 / 60, hint: '半江瑟瑟' },
  { id: 'night', label: '夜晚', time: '21:00', hour: 21, hint: '万家灯火' },
];

export const WEATHER_PRESETS = [
  { id: 'sunny', label: '晴', en: 'CLEAR' },
  { id: 'cloudy', label: '多云', en: 'CLOUDY' },
  { id: 'rain', label: '雨', en: 'RAIN' },
  { id: 'mist', label: '雾', en: 'MIST' },
];

// 两个全景机位：核心区电影机位 + 覆盖 1/2 号线全线的全域沙盘
export const VIEWS = {
  overview: {
    id: 'overview',
    name: '核心全景',
    en: 'CITY CORE',
    camera: { target: [520, 0, -120], position: [2900, 2550, 8200] },
  },
  all: {
    id: 'all',
    name: '全域沙盘',
    en: 'GREATER WUHU',
    camera: { target: [1800, 0, -1250], position: [7400, 29000, 26500] },
  },
};

const L = (id, name, en, category, lon, lat, extra) => {
  const [x, z] = project(lon, lat);
  return { id, name, en, category, x, z, ...extra };
};

export const LANDMARKS = [
  L('zhongjiang', '中江塔', 'ZHONGJIANG PAGODA', '古建', 118.35791, 31.32704, {
    anchorY: 48,
    focusY: 22,
    camera: { offset: [74, 56, 128], targetOffset: [0, 2, 0] },
    tagline: '双江汇流处的七级浮屠',
    desc: '立于青弋江入长江之口，砖石八角楼阁式塔身，青砖间以红砖叠涩，飞檐翘角。塔影入江，与临江桥、滨江天际线共同构成芜湖“江塔”意象。',
    facts: [
      ['形制', '八角楼阁式砖塔'],
      ['高度', '约 43 m'],
      ['年代', '明万历年间'],
    ],
  }),
  L('linjiang', '临江桥', 'LINJIANG BRIDGE', '桥梁', 118.35794, 31.32645, {
    anchorY: 78,
    focusY: 16,
    camera: { offset: [330, 250, 560], targetOffset: [0, 8, 20] },
    tagline: '一塔一桥，锁住青弋江口',
    desc: '临江桥跨越青弋江，北接镜湖老城，南连弋江新城。风帆形独塔斜拉索如竖琴张弦，与近旁的中江塔遥相呼应。',
    facts: [
      ['跨越', '青弋江'],
      ['主跨', '约 120 m'],
      ['桥型', '独塔斜拉桥'],
    ],
  }),
  L('yangtze-bridge', '芜湖长江大桥', 'WUHU YANGTZE RIVER BRIDGE', '桥梁', 118.3337, 31.3857, {
    anchorY: 96,
    focusY: 42,
    camera: { offset: [780, 540, 1120], targetOffset: [-150, 8, -10] },
    tagline: '公铁两用，一桥飞架南北',
    desc: '2000 年通车的芜湖长江大桥，是长江上重要的公铁两用斜拉桥，承载芜合高速与淮南铁路，拉开了江城跨江发展的序幕。',
    facts: [
      ['通车', '2000 年'],
      ['主跨', '312 m'],
      ['功能', '公路 + 铁路'],
    ],
  }),
  L('third-bridge', '芜湖长江三桥', 'THIRD YANGTZE BRIDGE', '桥梁', 118.342, 31.3558, {
    anchorY: 142,
    focusY: 46,
    camera: { offset: [660, 500, 1000], targetOffset: [-150, 10, -10] },
    tagline: '商合杭高铁的跨江新通道',
    desc: '2020 年通车的芜湖长江三桥，是商合杭高铁与城市快速路共用的公铁两用斜拉桥。门形桥塔与深钢桁梁横跨长江，是芜湖新的跨江地标。',
    facts: [
      ['通车', '2020 年'],
      ['主跨', '588 m'],
      ['功能', '高铁 + 城市快速路'],
    ],
  }),
  L('jiuzi', '鸠兹广场', 'JIUZI SQUARE', '城市客厅', 118.36594, 31.33409, {
    anchorY: 34,
    focusY: 12,
    camera: { offset: [118, 92, 178], targetOffset: [0, 6, 0] },
    tagline: '“鸠兹”古名的城市纪念',
    desc: '芜湖古称鸠兹。广场北依镜湖、东邻轨道交通站，中央“鸠顶泽瑞”青铜雕塑立于圆形铺装中心，弧形柱廊与环廊灯带是市民夜晚的聚集地。',
    facts: [
      ['古称', '鸠兹'],
      ['雕塑', '鸠顶泽瑞'],
      ['周边', '镜湖 · 中山路'],
    ],
  }),
  L('jinghu', '镜湖', 'JINGHU LAKE', '山水', 118.36793, 31.33034, {
    anchorY: 12,
    focusY: 2,
    camera: { offset: [260, 360, 520], targetOffset: [20, 0, -10] },
    tagline: '“镜湖细柳”，半城山水',
    desc: '镜湖分东西两湖，湖心岛、烟雨墩与曲桥相连。环湖垂柳、湖心亭与音乐喷泉，是芜湖老城最温柔的一汪水色。',
    facts: [
      ['格局', '东西双湖'],
      ['胜景', '镜湖细柳'],
      ['岸线', '约 2.6 km'],
    ],
  }),
  L('zheshan', '赭山 · 广济寺', 'ZHESHAN & GUANGJI TEMPLE', '山水', 118.37079, 31.343, {
    anchorY: 58,
    focusY: 26,
    camera: { offset: [560, 520, 900], targetOffset: [40, 0, 165] },
    tagline: '赭色山体，千年古刹',
    desc: '赭山因山石赭红得名，为芜湖城中制高点。山南广济寺始建于唐，寺内赭塔为北宋遗构，“赭塔晴岚”列古芜湖八景之首。',
    facts: [
      ['海拔', '约 86 m'],
      ['古刹', '广济寺（唐代）'],
      ['名景', '赭塔晴岚'],
    ],
  }),
  L('shenshan', '神山公园', 'SHENSHAN PARK', '山水', 118.3988, 31.3536, {
    anchorY: 124,
    focusY: 30,
    camera: { offset: [620, 215, 860], targetOffset: [-30, 44, -40] },
    tagline: '城东绿肺，神山与湖光',
    desc: '神山公园位于芜湖城东，是轨道交通 2 号线神山公园站旁的综合性城市公园。神山山体、环湖绿道、林荫与雕塑散布其间，是城东居民登高休憩的“绿肺”。',
    facts: [
      ['位置', '城东 · 神山'],
      ['轨道', '2 号线神山公园站'],
      ['特色', '山体 · 湖面 · 绿道'],
    ],
  }),
  L('zhongshan', '中山路步行街', 'ZHONGSHAN ROAD', '街巷', 118.36415, 31.33061, {
    anchorY: 14,
    focusY: 7,
    camera: { offset: [78, 40, -300], targetOffset: [-21, 1, -56] },
    tagline: '老城烟火与霓虹招牌',
    desc: '中山路步行街贯穿镜湖西岸的老城核心，骑楼与商厦林立。入夜后霓虹招牌、街灯与来往人潮，是芜湖最鲜活的市井切片。',
    facts: [
      ['长度', '约 650 m'],
      ['位置', '镜湖西岸'],
      ['气质', '老字号 · 夜经济'],
    ],
  }),
  L('station', '芜湖站', 'WUHU RAILWAY STATION', '门户', 118.386, 31.3498, {
    anchorY: 46,
    focusY: 18,
    camera: { offset: [402, 210, 675], targetOffset: [102, 8, 165] },
    tagline: '高铁时代的长江门户',
    desc: '芜湖站是宁安客专、合杭高铁与宁芜铁路的交会枢纽。舒展的白色横向百叶立面环抱中央椭圆玻璃幕墙，红色“芜湖站”三字立于檐顶；站前广场与地下轨道交通 2 号线在此换乘。',
    facts: [
      ['线路', '宁安 / 合杭 / 宁芜'],
      ['立面', '横向百叶 + 椭圆玻璃'],
      ['换乘', '轨道交通 2 号线（地下）'],
    ],
  }),
  L('ancient', '芜湖古城', 'WUHU ANCIENT CITY', '街巷', 118.37771, 31.32247, {
    anchorY: 30,
    focusY: 8,
    camera: { offset: [340, 330, 640], targetOffset: [10, 0, 105] },
    tagline: '青弋江畔的明清城厢',
    desc: '芜湖古城保留“十字街、四城门”的城厢格局。青砖黛瓦、马头墙与长虹门城楼重现旧时风貌，花街、南正街里灯笼高挂。',
    facts: [
      ['格局', '四门 · 十字街'],
      ['城门', '长虹门（南门）'],
      ['街区', '花街 · 南正街'],
    ],
  }),
  L('fantawild', '方特欢乐世界', 'FANTAWILD ADVENTURE', '乐园', 118.3706, 31.3795, {
    anchorY: 58,
    focusY: 26,
    camera: { offset: [430, 300, 680], targetOffset: [-50, 28, 10] },
    tagline: '银湖之畔的童话城堡',
    desc: '方特欢乐世界坐落于城北银湖片区，是芜湖最具人气的主题乐园之一。城堡、摩天轮与过山车在夜空亮起彩灯，延续着江城的欢乐气质。',
    facts: [
      ['片区', '城北银湖'],
      ['地标', '城堡 · 摩天轮 · 过山车'],
      ['夜场', '花车巡游 · 烟花'],
    ],
  }),
  L('binjiang', '滨江公园 · 老海关', 'BINJIANG PARK & OLD CUSTOMS', '山水', 118.3524, 31.3365, {
    anchorY: 38,
    focusY: 10,
    camera: { offset: [-300, 260, 520], targetOffset: [-40, 2, 20] },
    tagline: '长江岸线上的百年开埠记忆',
    desc: '滨江公园沿长江东岸铺展，老芜湖海关旧址的钟楼掩映在绿荫中。1876 年开埠的历史与今日江景步道在此叠合，是看长江落日的最佳位置。',
    facts: [
      ['开埠', '1876 年'],
      ['地标', '老海关钟楼'],
      ['岸线', '长江东岸景观带'],
    ],
  }),
  L('stadium', '奥体中心', 'WUHU OLYMPIC CENTER', '文体', 118.37603, 31.31064, {
    anchorY: 34,
    focusY: 12,
    camera: { offset: [240, 280, 470], targetOffset: [0, 2, 0] },
    tagline: '弋江之南的城市看台',
    desc: '芜湖奥林匹克公园主体育场以舒展的白色屋盖环抱绿茵与红色跑道，是江城大型赛事与演出的主场。夜晚灯光亮起时，像一枚落在城南的指环。',
    facts: [
      ['坐落', '弋江区'],
      ['功能', '赛事 · 演出 · 全民健身'],
      ['屋盖', '环形张拉膜'],
    ],
  }),
  L('church', '芜湖天主堂', 'ST. JOSEPH CATHEDRAL', '古建', 118.35731, 31.33127, {
    anchorY: 34,
    focusY: 14,
    camera: { offset: [86, 68, 150], targetOffset: [0, 4, 0] },
    tagline: '雨耕山下的双塔红砖',
    desc: '芜湖天主堂始建于 1887 年，为哥特式红砖教堂，双塔高耸，玫瑰窗与尖券门廊保存至今。它与雨耕山近代建筑群一同见证芜湖开埠史。',
    facts: [
      ['始建', '1887 年'],
      ['风格', '哥特式'],
      ['位置', '雨耕山北麓'],
    ],
  }),
];

export const LANDMARK_BY_ID = Object.fromEntries(LANDMARKS.map((l) => [l.id, l]));

// 用于 3D 场景中手工地标定位的局部坐标
export const SPOTS = {
  zhongjiang: [276, 2815],
  linjiang: { north: [292, 2596], south: [270, 3178] },
  yangtzeBridge: { east: [322, -3936], west: [-4385, -3428] },
  station: [2948, 305],
  jiuzi: [1040, 2035],
  jinghuEast: [1363, 2415],
  jinghuWest: [1057, 2480],
  zheshanHill: [1510, 990],
  shenshan: [4350, -120],
  guangjiTemple: [1560, 1445],
  guangjiPagoda: [1500, 1448],
  zhongshan: [[958, 2094], [917, 2193], [849, 2304], [792, 2503], [767, 2748]],
  ancientTown: [2160, 3330],
  ancientGate: [2215, 3660],
  fantawild: [1500, -2980],
  customs: [-325, 1623],
  church: [214, 2348],
  stadium: [2000, 4628],
  goldenEagle: [750, 1420],
};
