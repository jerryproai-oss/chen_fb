/**
 * 健康資訊與衛教參考資料（繁體中文台灣用語）
 *
 * 所有數值與臨床建議皆依衛福部國民健康署、台灣高血壓學會、
 * Mayo Clinic、Cleveland Clinic 與 AHA / ESC 指引查證整理。
 */

export type HealthGuideId = 'bp-inter-arm' | 'bp-722-pp' | 'other-vitals';

export interface HealthGuideThreshold {
  range: string;
  level: 'normal' | 'caution' | 'warning' | 'danger';
  meaning: string;
}

export interface HealthGuideSection {
  heading: string;
  items: string[];
}

export interface HealthGuideArticle {
  id: HealthGuideId;
  tabLabel: string;
  title: string;
  subtitle: string;
  updatedAt: string;
  sources: string;
  factCheckNote?: string;
  thresholds?: HealthGuideThreshold[];
  sections: HealthGuideSection[];
  emergencyAlert?: {
    title: string;
    body: string;
  };
}

export const HEALTH_GUIDES: HealthGuideArticle[] = [
  {
    id: 'bp-inter-arm',
    tabLabel: '左右手血壓差',
    title: '左右手血壓不一樣？雙臂血壓差判讀與正確量法',
    subtitle:
      '雙手輕微差距多屬正常生理現象，但若「收縮壓」長期相差過大，可能是血管狹窄或動脈硬化的重要警訊。',
    updatedAt: '2026-12-20 醫學查核收錄',
    sources: '衛生福利部國民健康署、台灣高血壓學會、AHA / ESC、Mayo Clinic',
    factCheckNote:
      '⚠️ 常見誤區釐清：網路文章常寫「10–20 mmHg 屬正常」並不精確。依國際心臟學會與國健署指引，健康成人雙臂收縮壓正常差值應 < 10 mmHg；10–14 mmHg 即需留意追蹤；≥ 15 mmHg（ESC 標準）與 ≥ 20 mmHg（國健署提醒標準）皆屬明顯警訊。',
    thresholds: [
      {
        range: '< 10 mmHg',
        level: 'normal',
        meaning: '正常範圍：因大血管分支角度與慣用手肌肉差異，多數人右手略高於左手約 5–10 mmHg（亦有少數人左手略高，均屬正常）。',
      },
      {
        range: '10 – 14 mmHg',
        level: 'caution',
        meaning: '邊緣觀察區：先確認兩側測量姿勢與壓脈帶一致；若多次固定同一側偏低，建議於備註記錄左右手並長期追蹤。',
      },
      {
        range: '≥ 15 mmHg',
        level: 'warning',
        meaning: '高度警戒：臨床上鎖骨下動脈狹窄或周邊動脈硬化的機率明顯增加，建議安排心臟內科評估。',
      },
      {
        range: '≥ 20 mmHg',
        level: 'danger',
        meaning: '明顯異常：衛福部國健署建議盡速尋求醫師診治，排查單側動脈阻塞或重大血管病變。',
      },
    ],
    sections: [
      {
        heading: '一、常見原因分類',
        items: [
          '生理與測量誤差（非疾病）：壓脈帶鬆緊／尺寸不一、手臂未置於與心臟同高、剛活動或情緒緊張、慣用側肌肉發達度不同。',
          '動脈粥樣硬化／鎖骨下動脈狹窄（中高齡最常見）：血管壁斑塊造成單側供血不足，患側血壓大幅下降，常伴隨單側手臂酸軟無力、發麻、冰冷或頭暈。',
          '胸廓出口症候群：鎖骨與第一肋骨間隙壓迫鎖骨下動脈，除單側血壓偏低外，常見舉手或特定姿勢下手臂麻痛。（註：單純頸椎退化主要壓迫神經，較少直接造成兩手肱動脈血壓大幅落差。）',
        ],
      },
      {
        heading: '二、在家正確測量與處理步驟',
        items: [
          '先排除測量誤差：靜坐休息 5 分鐘，雙腳平放、手臂置於桌面與心臟同高，兩手使用相同壓脈帶鬆緊度並間隔 1–2 分鐘複測。',
          '初次「左右開弓」，日後以「高者為準」：首次建立基準時左右手各量一次；確認哪一側數值長期較高後，往後每日居家追蹤固定量「較高的那一側手臂」。',
          '及時就醫檢查：若多日複測雙手收縮壓仍固定相差 ≥ 15–20 mmHg，可先匯出本系統的 CSV 或 PDF 血壓報告，掛「心臟內科」由醫師安排血管超音波等檢查。',
          '日常護血管：採少油少鹽飲食、戒菸、規律有氧運動並穩定控制血壓與血脂。',
        ],
      },
    ],
    emergencyAlert: {
      title: '急症警訊：主動脈剝離（請立刻撥打 119）',
      body: '若雙手血壓突然出現巨大落差，並伴隨「突發劇烈撕裂樣胸痛或背痛」、冒冷汗、呼吸困難、意識模糊或單側肢體無力，屬高致死率急症，請勿自行觀察，務必立即撥打 119 送醫。',
    },
  },
  {
    id: 'bp-722-pp',
    tabLabel: '722 原則與脈壓差',
    title: '居家血壓「722 原則」與「脈壓差」判讀指南',
    subtitle:
      '避免門診「白袍效應」誤判，搭配脈壓差觀察血管彈性，更能提早掌握心血管健康。',
    updatedAt: '2026-12-19 醫學查核收錄',
    sources: '衛生福利部國民健康署、台灣高血壓學會、Cleveland Clinic / Mayo Clinic',
    thresholds: [
      {
        range: '< 130/80 mmHg',
        level: 'normal',
        meaning: '居家血壓達標標準（理想約 120/80 mmHg）；若持續 ≥ 140/90 mmHg 屬高血壓警戒。',
      },
      {
        range: '脈壓差 30–50 mmHg',
        level: 'normal',
        meaning: '脈壓差（收縮壓 − 舒張壓）正常範圍，理想值約 40 mmHg（如 120/80）。',
      },
      {
        range: '脈壓差 > 60 mmHg',
        level: 'danger',
        meaning: '脈壓差過大：反映大動脈彈性流失或動脈硬化，屬獨立心血管風險指標。',
      },
      {
        range: '脈壓差 < 30 mmHg',
        level: 'warning',
        meaning: '脈壓差過小：高低壓過於接近，可能代表心搏輸出量偏低或周邊血管阻力異常。',
      },
    ],
    sections: [
      {
        heading: '「722」居家血壓測量口訣',
        items: [
          '7（連續七天）：連續量測 7 天作為評估週期。',
          '2（早晚兩回）：每天起床後 1 小時內（排尿後、吃早餐及服藥前）與睡覺前 1 小時內各量一次。',
          '2（每次兩遍）：每回量測 2 遍，兩遍間隔 1 分鐘並記錄（本系統會自動為同日多筆量測計算平均值與脈壓差）。',
        ],
      },
      {
        heading: '量測前注意事項',
        items: [
          '量測前 30 分鐘避免喝咖啡、濃茶、抽菸或劇烈運動，並先如廁排空膀胱。',
          '坐姿有靠背、不翹腳，保持安靜不說話，袖帶下緣距離手肘內側約 2 指寬。',
        ],
      },
    ],
  },
  {
    id: 'other-vitals',
    tabLabel: '心率 / 血糖 / 血氧',
    title: '常用生理指標日常正常範圍與就醫提醒',
    subtitle: '搭配血壓以外的各項生命徵象，幫助家人更全面判讀健康趨勢。',
    updatedAt: '2026-12-20 彙整',
    sources: '衛生福利部國民健康署、臨床檢驗標準',
    sections: [
      {
        heading: '各指標成年人一般參考值',
        items: [
          '靜止心率：正常 60–100 bpm（規律運動者可能為 50–60 bpm）；若長期 > 100 或 < 50 且伴隨心悸、胸悶或頭暈應就醫。',
          '血糖（mg/dL）：空腹正常 70–100、飯後 2 小時 < 140；空腹 ≥ 126 mg/dL 應與醫師確認是否為糖尿病或糖耐受不良。',
          '體溫：正常約 36.1–37.2°C；≥ 37.5°C 視為發燒，≥ 38.5°C 屬高燒。',
          '血氧飽和度（SpO2）：正常 95–100%；< 94% 為偏低需留意呼吸狀況，< 90% 屬危險缺氧應立即就醫。',
        ],
      },
    ],
  },
];
