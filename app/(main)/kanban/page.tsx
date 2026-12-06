'use client';

import { useState, useEffect, useRef } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  LayoutGrid,
  Plus,
  Search,
  MoreHorizontal,
  Columns3,
  CreditCard,
  Globe,
  Lock,
  Pencil,
  Archive,
  Trash2,
  X,
  ArrowLeft,
} from 'lucide-react';
import HelpGuide from '@/components/ui/HelpGuide';
import { kanbanHelp } from '@/lib/constants/help-content';
import { KANBAN_TEMPLATES, KANBAN_TEMPLATE_MAP, type KanbanTemplateCategory } from '@/lib/kanban/templates';
import styles from './page.module.css';

interface BoardItem {
  id: string;
  title: string;
  emoji: string;
  description: string | null;
  visibility: 'FAMILY' | 'PRIVATE';
  archived: boolean;
  creatorId: string;
  creator: { id: string; displayName: string; avatarUrl: string | null };
  columnsCount: number;
  cardsCount: number;
  createdAt: string;
  updatedAt: string;
}

type FilterType = 'all' | 'family' | 'private' | 'archived';
type TemplateFilterType = 'all' | KanbanTemplateCategory;

const EMOJIS = [
  '📋', '📊', '🏗️', '🚀', '🐛', '🚢', '🏭', '🗺️',
  '📣', '🎯', '🛍️', '🚚', '📱', '🤝', '📈', '🏷️',
  '🏅', '🏋️', '🏆', '🩹', '🐉', '⏱️', '🔥', '💪',
  '🎧', '💻', '⚙️', '💡', '🏠', '✈️', '🛒', '📚',
];

export default function KanbanListPage() {
  const router = useRouter();
  const [boards, setBoards] = useState<BoardItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [filter, setFilter] = useState<FilterType>('all');
  const [search, setSearch] = useState('');
  const [showCreate, setShowCreate] = useState(false);
  const [menuBoardId, setMenuBoardId] = useState<string | null>(null);
  const menuRef = useRef<HTMLDivElement>(null);

  // 建立看板表單狀態
  const [templateFilter, setTemplateFilter] = useState<TemplateFilterType>('all');
  const [selectedTemplate, setSelectedTemplate] = useState<string | null>(null);
  const [formTitle, setFormTitle] = useState('');
  const [formEmoji, setFormEmoji] = useState('📋');
  const [formDesc, setFormDesc] = useState('');
  const [formVisibility, setFormVisibility] = useState<'FAMILY' | 'PRIVATE'>('FAMILY');
  const [creating, setCreating] = useState(false);

  async function fetchBoards() {
    setLoading(true);
    try {
      const params = new URLSearchParams();
      if (filter !== 'all') params.set('filter', filter);
      if (search.trim()) params.set('search', search.trim());
      const res = await fetch(`/api/kanban?${params}`);
      if (!res.ok) throw new Error();
      const data = await res.json();
      setBoards(data.boards || []);
    } catch {
      setBoards([]);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    fetchBoards();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filter]);

  // 關閉選單
  useEffect(() => {
    if (!menuBoardId) return;
    const handler = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setMenuBoardId(null);
      }
    };
    document.addEventListener('mousedown', handler);
    return () => document.removeEventListener('mousedown', handler);
  }, [menuBoardId]);

  async function handleSearch(e: React.FormEvent) {
    e.preventDefault();
    fetchBoards();
  }

  async function handleCreate() {
    setCreating(true);
    try {
      const res = await fetch('/api/kanban', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(
          selectedTemplate
            ? {
                template: selectedTemplate,
                title: formTitle.trim() || undefined,
                emoji: formEmoji || undefined,
                description: formDesc.trim() || undefined,
                visibility: formVisibility,
              }
            : {
                title: formTitle.trim(),
                emoji: formEmoji,
                description: formDesc.trim() || undefined,
                visibility: formVisibility,
              },
        ),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data.error || '建立失敗');
      }
      const data = await res.json();
      setShowCreate(false);
      router.push(`/kanban/${data.board.id}`);
    } catch (err) {
      alert(err instanceof Error ? err.message : '建立看板失敗');
    } finally {
      setCreating(false);
    }
  }

  async function handleArchive(boardId: string, archived: boolean) {
    try {
      await fetch(`/api/kanban/${boardId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ archived }),
      });
      setMenuBoardId(null);
      fetchBoards();
    } catch {
      alert('操作失敗');
    }
  }

  async function handleDelete(boardId: string) {
    if (!confirm('確定要刪除此看板？所有欄位和卡片都會一併刪除。')) return;
    try {
      const res = await fetch(`/api/kanban/${boardId}`, { method: 'DELETE' });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data.error || '刪除失敗');
      }
      setMenuBoardId(null);
      fetchBoards();
    } catch (err) {
      alert(err instanceof Error ? err.message : '刪除看板失敗');
    }
  }

  function resetForm() {
    setTemplateFilter('all');
    setSelectedTemplate(null);
    setFormTitle('');
    setFormEmoji('📋');
    setFormDesc('');
    setFormVisibility('FAMILY');
  }

  const workTemplatesCount = KANBAN_TEMPLATES.filter((t) => t.category === 'work').length;
  const marketingTemplatesCount = KANBAN_TEMPLATES.filter((t) => t.category === 'marketing').length;
  const sportsTemplatesCount = KANBAN_TEMPLATES.filter((t) => t.category === 'sports').length;
  const lifeTemplatesCount = KANBAN_TEMPLATES.filter((t) => t.category === 'life').length;
  const visibleTemplates =
    templateFilter === 'all'
      ? KANBAN_TEMPLATES
      : KANBAN_TEMPLATES.filter((t) => t.category === templateFilter);
  const activeTemplateObj = selectedTemplate ? KANBAN_TEMPLATE_MAP[selectedTemplate] : null;

  const canSubmit = selectedTemplate || formTitle.trim().length > 0;

  return (
    <div className={styles.page}>
      <div className={styles.header}>
        <div className={styles.headerLeft}>
          <Link href="/profile" className={styles.backLink}>
            <ArrowLeft size={18} />
          </Link>
          <h1 className={styles.title}>
            <LayoutGrid size={22} />
            看板
            <HelpGuide content={kanbanHelp} />
          </h1>
        </div>
      </div>

      {/* 搜尋與篩選 */}
      <div className={styles.controls}>
        <form className={styles.searchRow} onSubmit={handleSearch}>
          <input
            className={styles.searchInput}
            placeholder="搜尋看板..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
          <button type="button" className={styles.createBtn} onClick={() => { resetForm(); setShowCreate(true); }}>
            <Plus size={16} />
            新增
          </button>
        </form>
        <div className={styles.filterRow}>
          {([
            ['all', '全部'],
            ['family', '家庭'],
            ['private', '個人'],
            ['archived', '已封存'],
          ] as [FilterType, string][]).map(([key, label]) => (
            <button
              key={key}
              className={`${styles.filterChip} ${filter === key ? styles.filterChipActive : ''}`}
              onClick={() => setFilter(key)}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      {/* 看板列表 */}
      {loading ? (
        <div className={styles.loading}>載入中...</div>
      ) : boards.length === 0 ? (
        <div className={styles.emptyState}>
          <div className={styles.emptyEmoji}>📋</div>
          <div className={styles.emptyTitle}>還沒有看板</div>
          <div className={styles.emptyDesc}>
            建立第一個看板，開始用拖拉的方式管理家庭任務吧！
          </div>
          <button className={styles.createBtn} onClick={() => { resetForm(); setShowCreate(true); }}>
            <Plus size={16} />
            建立看板
          </button>
        </div>
      ) : (
        <div className={styles.boardGrid}>
          {boards.map((board) => (
            <div key={board.id} className={styles.boardCard}>
              <Link href={`/kanban/${board.id}`} style={{ display: 'contents' }}>
                <div className={styles.boardEmoji}>{board.emoji}</div>
                <div className={styles.boardInfo}>
                  <div className={styles.boardTitle}>
                    {board.title}
                    <span className={`${styles.visibilityBadge} ${board.visibility === 'FAMILY' ? styles.badgeFamily : styles.badgePrivate}`}>
                      {board.visibility === 'FAMILY' ? <Globe size={11} /> : <Lock size={11} />}
                      {board.visibility === 'FAMILY' ? '家庭' : '個人'}
                    </span>
                    {board.archived && <span className={styles.archivedBadge}>已封存</span>}
                  </div>
                  {board.description && <div className={styles.boardDesc}>{board.description}</div>}
                  <div className={styles.boardMeta}>
                    <span className={styles.metaItem}>
                      <Columns3 size={13} />
                      {board.columnsCount} 欄
                    </span>
                    <span className={styles.metaItem}>
                      <CreditCard size={13} />
                      {board.cardsCount} 張卡片
                    </span>
                  </div>
                </div>
              </Link>
              <button
                className={styles.boardMenuBtn}
                onClick={(e) => { e.preventDefault(); e.stopPropagation(); setMenuBoardId(menuBoardId === board.id ? null : board.id); }}
              >
                <MoreHorizontal size={18} />
              </button>
              {menuBoardId === board.id && (
                <div className={styles.boardMenu} ref={menuRef}>
                  <button className={styles.boardMenuItem} onClick={() => { setMenuBoardId(null); router.push(`/kanban/${board.id}`); }}>
                    <Pencil size={15} /> 編輯
                  </button>
                  <button className={styles.boardMenuItem} onClick={() => handleArchive(board.id, !board.archived)}>
                    <Archive size={15} /> {board.archived ? '取消封存' : '封存'}
                  </button>
                  <button className={`${styles.boardMenuItem} ${styles.boardMenuItemDanger}`} onClick={() => handleDelete(board.id)}>
                    <Trash2 size={15} /> 刪除
                  </button>
                </div>
              )}
            </div>
          ))}
        </div>
      )}

      {/* 新增看板 Modal */}
      {showCreate && (
        <div className={styles.modal}>
          <div className={styles.modalBackdrop} onClick={() => setShowCreate(false)} />
          <div className={styles.modalContent}>
            <button className={styles.modalClose} onClick={() => setShowCreate(false)}>
              <X size={20} />
            </button>
            <div className={styles.modalTitle}>
              <Plus size={20} />
              建立新看板
            </div>

            {/* 範本選擇 */}
            <div className={styles.templateHeaderRow}>
              <div className={styles.formLabel} style={{ marginBottom: 0 }}>從範本開始</div>
              <div className={styles.templateTabs} role="group" aria-label="範本分類">
                <button
                  type="button"
                  className={`${styles.templateTab} ${templateFilter === 'all' ? styles.templateTabActive : ''}`}
                  aria-pressed={templateFilter === 'all'}
                  onClick={() => setTemplateFilter('all')}
                >
                  全部 ({KANBAN_TEMPLATES.length})
                </button>
                <button
                  type="button"
                  className={`${styles.templateTab} ${templateFilter === 'work' ? styles.templateTabActive : ''}`}
                  aria-pressed={templateFilter === 'work'}
                  onClick={() => setTemplateFilter('work')}
                >
                  💻 軟體與生產 ({workTemplatesCount})
                </button>
                <button
                  type="button"
                  className={`${styles.templateTab} ${templateFilter === 'marketing' ? styles.templateTabActive : ''}`}
                  aria-pressed={templateFilter === 'marketing'}
                  onClick={() => setTemplateFilter('marketing')}
                >
                  📣 行銷與電商 ({marketingTemplatesCount})
                </button>
                <button
                  type="button"
                  className={`${styles.templateTab} ${templateFilter === 'sports' ? styles.templateTabActive : ''}`}
                  aria-pressed={templateFilter === 'sports'}
                  onClick={() => setTemplateFilter('sports')}
                >
                  🏅 體育與訓練 ({sportsTemplatesCount})
                </button>
                <button
                  type="button"
                  className={`${styles.templateTab} ${templateFilter === 'life' ? styles.templateTabActive : ''}`}
                  aria-pressed={templateFilter === 'life'}
                  onClick={() => setTemplateFilter('life')}
                >
                  🏠 家庭與生活 ({lifeTemplatesCount})
                </button>
              </div>
            </div>

            <div className={styles.templateGrid}>
              {visibleTemplates.map((t) => {
                const isSelected = selectedTemplate === t.key;
                return (
                  <button
                    key={t.key}
                    type="button"
                    aria-pressed={isSelected}
                    className={`${styles.templateCard} ${isSelected ? styles.templateCardActive : ''}`}
                    onClick={() => {
                      if (isSelected) {
                        setSelectedTemplate(null);
                        setFormTitle('');
                        setFormEmoji('📋');
                      } else {
                        setSelectedTemplate(t.key);
                        setFormTitle(t.title);
                        setFormEmoji(t.emoji);
                      }
                    }}
                  >
                    <div className={styles.templateEmoji}>{t.emoji}</div>
                    <div className={styles.templateTitle}>{t.title}</div>
                    <div className={styles.templateDesc}>{t.desc}</div>
                  </button>
                );
              })}
            </div>

            {activeTemplateObj ? (
              <div className={styles.selectedTemplateHint}>
                <span>
                  已選用「{activeTemplateObj.emoji} {activeTemplateObj.title}」範本欄位，可直接在下方修改看板名稱或圖示
                </span>
                <button
                  type="button"
                  className={styles.clearTemplateBtn}
                  onClick={() => {
                    setSelectedTemplate(null);
                    setFormTitle('');
                    setFormEmoji('📋');
                  }}
                >
                  改為空白看板
                </button>
              </div>
            ) : (
              <div className={styles.divider}>或自訂看板</div>
            )}

            {/* 自訂 / 微調表單 */}
            <div className={styles.formGroup}>
              <label className={styles.formLabel}>圖示</label>
              <div className={styles.emojiPicker}>
                {EMOJIS.map((e) => (
                  <button
                    key={e}
                    type="button"
                    className={`${styles.emojiBtn} ${formEmoji === e ? styles.emojiBtnActive : ''}`}
                    onClick={() => setFormEmoji(e)}
                  >
                    {e}
                  </button>
                ))}
              </div>
            </div>

            <div className={styles.formGroup}>
              <label className={styles.formLabel} htmlFor="kanban-board-title">看板名稱</label>
              <input
                id="kanban-board-title"
                className={styles.formInput}
                placeholder={activeTemplateObj ? activeTemplateObj.title : '例如：週末計畫、官網改版專案'}
                value={formTitle}
                onChange={(e) => setFormTitle(e.target.value)}
                maxLength={50}
              />
            </div>

            <div className={styles.formGroup}>
              <label className={styles.formLabel} htmlFor="kanban-board-desc">描述（選填）</label>
              <input
                id="kanban-board-desc"
                className={styles.formInput}
                placeholder="看板說明..."
                value={formDesc}
                onChange={(e) => setFormDesc(e.target.value)}
              />
            </div>

            <div className={styles.formGroup}>
              <label className={styles.formLabel}>可見度</label>
              <div className={styles.visibilityToggle}>
                <button
                  type="button"
                  className={`${styles.visibilityBtn} ${formVisibility === 'FAMILY' ? styles.visibilityBtnActive : ''}`}
                  onClick={() => setFormVisibility('FAMILY')}
                >
                  <Globe size={16} /> 家庭共用
                </button>
                <button
                  type="button"
                  className={`${styles.visibilityBtn} ${formVisibility === 'PRIVATE' ? styles.visibilityBtnActive : ''}`}
                  onClick={() => setFormVisibility('PRIVATE')}
                >
                  <Lock size={16} /> 個人私用
                </button>
              </div>
            </div>

            <button
              type="button"
              className={styles.submitBtn}
              onClick={handleCreate}
              disabled={!canSubmit || creating}
            >
              {creating ? '建立中...' : '建立看板'}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
