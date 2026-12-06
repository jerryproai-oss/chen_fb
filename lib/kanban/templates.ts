/**
 * 看板預設範本定義（前後端共用單一來源）
 */

export type KanbanTemplateCategory = 'work' | 'marketing' | 'sports' | 'life';

export interface KanbanTemplateColumn {
  title: string;
  color: string;
}

export interface KanbanTemplateDefinition {
  key: string;
  category: KanbanTemplateCategory;
  emoji: string;
  title: string;
  desc: string;
  columns: KanbanTemplateColumn[];
}

export const KANBAN_TEMPLATES: KanbanTemplateDefinition[] = [
  // ── 軟體與專案 / 生產管理範本 ─────────────────────────────
  {
    key: 'project',
    category: 'work',
    emoji: '📊',
    title: '專案管理',
    desc: '待辦・進行中・待驗收・已完成',
    columns: [
      { title: '待辦事項', color: '#e3f2fd' },
      { title: '進行中', color: '#fff3e0' },
      { title: '待驗收', color: '#f3e5f5' },
      { title: '已完成', color: '#e8f5e9' },
    ],
  },
  {
    key: 'software_design',
    category: 'work',
    emoji: '🏗️',
    title: '軟體設計',
    desc: '需求・架構・原型・評審定案',
    columns: [
      { title: '需求分析', color: '#e3f2fd' },
      { title: '架構設計', color: '#f3e5f5' },
      { title: 'UI / 原型', color: '#fff3e0' },
      { title: '評審定案', color: '#e8f5e9' },
    ],
  },
  {
    key: 'sprint',
    category: 'work',
    emoji: '🚀',
    title: '敏捷開發 Sprint',
    desc: 'Backlog・開發・Review・測試・上線',
    columns: [
      { title: '待辦 Backlog', color: '#e3f2fd' },
      { title: '開發中', color: '#fff3e0' },
      { title: 'Code Review', color: '#f3e5f5' },
      { title: '測試驗證', color: '#fce4ec' },
      { title: '已上線', color: '#e8f5e9' },
    ],
  },
  {
    key: 'bug_tracker',
    category: 'work',
    emoji: '🐛',
    title: 'Bug 缺陷追蹤',
    desc: '回報・重現・修復・驗證・結案',
    columns: [
      { title: '新回報', color: '#fce4ec' },
      { title: '分析重現', color: '#fff3e0' },
      { title: '修復中', color: '#e3f2fd' },
      { title: '待回歸測試', color: '#f3e5f5' },
      { title: '已解決', color: '#e8f5e9' },
    ],
  },
  {
    key: 'release',
    category: 'work',
    emoji: '🚢',
    title: '版本發布上線',
    desc: '清單・預備測試・部署・穩定運行',
    columns: [
      { title: '發布清單', color: '#e3f2fd' },
      { title: '預備測試', color: '#fff3e0' },
      { title: '部署上線', color: '#f3e5f5' },
      { title: '已穩定運行', color: '#e8f5e9' },
    ],
  },
  {
    key: 'production',
    category: 'work',
    emoji: '🏭',
    title: '生產製造管理',
    desc: '接單・備料・加工・品檢・出貨',
    columns: [
      { title: '接單排程', color: '#e3f2fd' },
      { title: '備料準備', color: '#fff3e0' },
      { title: '生產加工', color: '#f3e5f5' },
      { title: '品檢 QC', color: '#fce4ec' },
      { title: '完工出貨', color: '#e8f5e9' },
    ],
  },
  {
    key: 'roadmap',
    category: 'work',
    emoji: '🗺️',
    title: '產品路線圖',
    desc: '靈感・短期規劃・執行・已推出',
    columns: [
      { title: '靈感收集', color: '#f3e5f5' },
      { title: '短期規劃', color: '#e3f2fd' },
      { title: '開發執行', color: '#fff3e0' },
      { title: '已推出', color: '#e8f5e9' },
    ],
  },
  {
    key: 'support',
    category: 'work',
    emoji: '🎧',
    title: '客服與維運工單',
    desc: '新進・排查・待確認・已結案',
    columns: [
      { title: '新進工單', color: '#fce4ec' },
      { title: '處理排查', color: '#fff3e0' },
      { title: '待客戶確認', color: '#e3f2fd' },
      { title: '已結案', color: '#e8f5e9' },
    ],
  },

  // ── 行銷、企劃與電商範本 ─────────────────────────────────
  {
    key: 'marketing_campaign',
    category: 'marketing',
    emoji: '📣',
    title: '行銷活動規劃',
    desc: '構想・素材・投放・成效・復盤',
    columns: [
      { title: '活動構想', color: '#f3e5f5' },
      { title: '素材製作', color: '#fff3e0' },
      { title: '投放執行', color: '#e3f2fd' },
      { title: '成效追蹤', color: '#fce4ec' },
      { title: '結案復盤', color: '#e8f5e9' },
    ],
  },
  {
    key: 'planning',
    category: 'marketing',
    emoji: '🎯',
    title: '商務與專案企劃',
    desc: '發想・撰寫・審核・執行・結案',
    columns: [
      { title: '議題發想', color: '#f3e5f5' },
      { title: '企劃撰寫', color: '#e3f2fd' },
      { title: '提案審核', color: '#fff3e0' },
      { title: '執行推進', color: '#fce4ec' },
      { title: '結案彙整', color: '#e8f5e9' },
    ],
  },
  {
    key: 'ecommerce_listing',
    category: 'marketing',
    emoji: '🛍️',
    title: '電商商品上架',
    desc: '選品・圖文・設價・審核・開賣',
    columns: [
      { title: '選品開發', color: '#f3e5f5' },
      { title: '商品攝影 / 圖文', color: '#fff3e0' },
      { title: '價格 / 庫存設定', color: '#e3f2fd' },
      { title: '測試審核', color: '#fce4ec' },
      { title: '已上架開賣', color: '#e8f5e9' },
    ],
  },
  {
    key: 'ecommerce_fulfillment',
    category: 'marketing',
    emoji: '🚚',
    title: '電商訂單與出貨',
    desc: '新訂單・揀貨・出貨・配送・售後',
    columns: [
      { title: '新進訂單', color: '#fce4ec' },
      { title: '揀貨備貨', color: '#fff3e0' },
      { title: '包裝出貨', color: '#e3f2fd' },
      { title: '配送追蹤', color: '#f3e5f5' },
      { title: '完成 / 售後', color: '#e8f5e9' },
    ],
  },
  {
    key: 'social_content',
    category: 'marketing',
    emoji: '📱',
    title: '社群內容經營',
    desc: '選題・文案・製圖剪輯・排程・數據',
    columns: [
      { title: '選題靈感', color: '#f3e5f5' },
      { title: '文案腳本', color: '#e3f2fd' },
      { title: '圖影製作', color: '#fff3e0' },
      { title: '排程發布', color: '#fce4ec' },
      { title: '數據互動', color: '#e8f5e9' },
    ],
  },
  {
    key: 'kol_collab',
    category: 'marketing',
    emoji: '🤝',
    title: 'KOL / 團購合作',
    desc: '洽談・寄品・審稿・上線・請款',
    columns: [
      { title: '名單洽談', color: '#e3f2fd' },
      { title: '寄品試用', color: '#fff3e0' },
      { title: '圖文審稿', color: '#f3e5f5' },
      { title: '上線追蹤', color: '#fce4ec' },
      { title: '結算請款', color: '#e8f5e9' },
    ],
  },

  // ── 體育、國手與訓練範本 ─────────────────────────────────
  {
    key: 'sports_training',
    category: 'sports',
    emoji: '🏋️',
    title: '日常體能與專項訓練',
    desc: '計畫・體能基本功・專項・恢復・完成',
    columns: [
      { title: '訓練計畫', color: '#e3f2fd' },
      { title: '體能 / 基本功', color: '#fff3e0' },
      { title: '專項技術', color: '#f3e5f5' },
      { title: '恢復伸展', color: '#fce4ec' },
      { title: '完成紀錄', color: '#e8f5e9' },
    ],
  },
  {
    key: 'national_team_prep',
    category: 'sports',
    emoji: '🏅',
    title: '國手選拔與備戰',
    desc: '門檻目標・階段集訓・模擬實戰・出賽',
    columns: [
      { title: '選拔門檻 / 目標', color: '#f3e5f5' },
      { title: '階段集訓', color: '#fff3e0' },
      { title: '模擬實戰', color: '#e3f2fd' },
      { title: '狀態調整', color: '#fce4ec' },
      { title: '正式出賽', color: '#e8f5e9' },
    ],
  },
  {
    key: 'competition_prep',
    category: 'sports',
    emoji: '🏆',
    title: '賽事報名與出賽籌備',
    desc: '報名・備戰・裝備交通・出賽・檢討',
    columns: [
      { title: '賽事資訊 / 報名', color: '#e3f2fd' },
      { title: '備戰清單', color: '#fff3e0' },
      { title: '裝備與交通住宿', color: '#f3e5f5' },
      { title: '檢錄出賽', color: '#fce4ec' },
      { title: '賽後檢討', color: '#e8f5e9' },
    ],
  },
  {
    key: 'sports_rehab',
    category: 'sports',
    emoji: '🩹',
    title: '運動防護與復健',
    desc: '評估・治療・肌力復健・測試・歸隊',
    columns: [
      { title: '不適評估', color: '#fce4ec' },
      { title: '治療與冰熱敷', color: '#fff3e0' },
      { title: '肌力復健', color: '#e3f2fd' },
      { title: '低強度測試', color: '#f3e5f5' },
      { title: '健康歸隊', color: '#e8f5e9' },
    ],
  },
  {
    key: 'team_tactics',
    category: 'sports',
    emoji: '🐉',
    title: '團隊陣容與套路排練',
    desc: '編排設計・分組拆練・整隊合練・定型',
    columns: [
      { title: '動作 / 戰術設計', color: '#f3e5f5' },
      { title: '分組拆練', color: '#fff3e0' },
      { title: '整隊合練', color: '#e3f2fd' },
      { title: '錄影檢討修正', color: '#fce4ec' },
      { title: '定型上陣', color: '#e8f5e9' },
    ],
  },

  // ── 家庭與生活範本 ─────────────────────────────────────────
  {
    key: 'chores',
    category: 'life',
    emoji: '🏠',
    title: '家務管理',
    desc: '待辦・進行中・完成',
    columns: [
      { title: '待辦', color: '#e3f2fd' },
      { title: '進行中', color: '#fff3e0' },
      { title: '完成', color: '#e8f5e9' },
    ],
  },
  {
    key: 'travel',
    category: 'life',
    emoji: '✈️',
    title: '旅行規劃',
    desc: '構想・規劃・預訂・出發',
    columns: [
      { title: '構想', color: '#f3e5f5' },
      { title: '規劃中', color: '#fff3e0' },
      { title: '已預訂', color: '#e3f2fd' },
      { title: '出發！', color: '#e8f5e9' },
    ],
  },
  {
    key: 'shopping',
    category: 'life',
    emoji: '🛒',
    title: '採購清單',
    desc: '待買・已買',
    columns: [
      { title: '待買', color: '#fff3e0' },
      { title: '已買', color: '#e8f5e9' },
    ],
  },
  {
    key: 'study',
    category: 'life',
    emoji: '📚',
    title: '學習追蹤',
    desc: '待學習・進行中・完成・複習',
    columns: [
      { title: '待學習', color: '#e3f2fd' },
      { title: '進行中', color: '#fff3e0' },
      { title: '已完成', color: '#e8f5e9' },
      { title: '複習', color: '#fce4ec' },
    ],
  },
  {
    key: 'health',
    category: 'life',
    emoji: '💪',
    title: '健康管理',
    desc: '目標・執行中・已達成',
    columns: [
      { title: '目標', color: '#e3f2fd' },
      { title: '執行中', color: '#fff3e0' },
      { title: '已達成', color: '#e8f5e9' },
    ],
  },
  {
    key: 'meal',
    category: 'life',
    emoji: '🍽️',
    title: '每週菜單',
    desc: '週一至週日・備料・完成',
    columns: [
      { title: '週一～三', color: '#fce4ec' },
      { title: '週四～五', color: '#e3f2fd' },
      { title: '週六～日', color: '#f3e5f5' },
      { title: '備料', color: '#fff3e0' },
      { title: '完成', color: '#e8f5e9' },
    ],
  },
  {
    key: 'budget',
    category: 'life',
    emoji: '💰',
    title: '家庭預算',
    desc: '規劃・待繳・已繳',
    columns: [
      { title: '規劃', color: '#e3f2fd' },
      { title: '待繳', color: '#fff3e0' },
      { title: '已繳', color: '#e8f5e9' },
    ],
  },
  {
    key: 'event',
    category: 'life',
    emoji: '🎉',
    title: '活動企劃',
    desc: '發想・準備・執行・回顧',
    columns: [
      { title: '發想', color: '#f3e5f5' },
      { title: '準備中', color: '#fff3e0' },
      { title: '執行', color: '#e3f2fd' },
      { title: '回顧', color: '#e8f5e9' },
    ],
  },
  {
    key: 'reading',
    category: 'life',
    emoji: '📖',
    title: '閱讀計畫',
    desc: '想讀・閱讀中・讀完・推薦',
    columns: [
      { title: '想讀', color: '#f3e5f5' },
      { title: '閱讀中', color: '#fff3e0' },
      { title: '讀完', color: '#e8f5e9' },
      { title: '推薦', color: '#fce4ec' },
    ],
  },
  {
    key: 'moving',
    category: 'life',
    emoji: '📦',
    title: '搬家清單',
    desc: '打包・搬運・整理・完成',
    columns: [
      { title: '打包', color: '#fff3e0' },
      { title: '搬運', color: '#e3f2fd' },
      { title: '整理', color: '#f3e5f5' },
      { title: '完成', color: '#e8f5e9' },
    ],
  },
  {
    key: 'pet',
    category: 'life',
    emoji: '🐾',
    title: '寵物照顧',
    desc: '餵食・清潔・就醫・用品',
    columns: [
      { title: '餵食', color: '#fff3e0' },
      { title: '清潔', color: '#e3f2fd' },
      { title: '就醫', color: '#fce4ec' },
      { title: '用品', color: '#f3e5f5' },
    ],
  },
  {
    key: 'garden',
    category: 'life',
    emoji: '🌱',
    title: '園藝種植',
    desc: '播種・照顧・收成',
    columns: [
      { title: '播種', color: '#e3f2fd' },
      { title: '照顧', color: '#fff3e0' },
      { title: '收成', color: '#e8f5e9' },
    ],
  },
];

export const KANBAN_TEMPLATE_MAP: Record<string, KanbanTemplateDefinition> = Object.fromEntries(
  KANBAN_TEMPLATES.map((t) => [t.key, t]),
);
