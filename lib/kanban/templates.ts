/**
 * 看板預設範本定義（前後端共用單一來源）
 */

export type KanbanTemplateCategory = 'work' | 'life';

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
