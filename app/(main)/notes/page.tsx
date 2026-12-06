'use client';

import { useState, useEffect, useCallback } from 'react';
import Link from 'next/link';
import {
  ArrowLeft,
  Plus,
  Search,
  Pin,
  Lock,
  Users,
  UserCheck,
  Tag,
  FileEdit,
  Trash2,
} from 'lucide-react';
import HelpGuide from '@/components/ui/HelpGuide';
import { notesHelp } from '@/lib/constants/help-content';
import {
  clearLocalNoteDraft,
  listUnsyncedLocalNoteDrafts,
  type LocalNoteDraft,
  type NoteStatusType,
} from '@/lib/notes/draft';
import styles from './page.module.css';

interface NoteTag {
  id: string;
  name: string;
}

interface NoteItem {
  id: string;
  title: string;
  content: string;
  color: string | null;
  pinned: boolean;
  status?: NoteStatusType;
  visibility: 'PRIVATE' | 'FAMILY' | 'SELECTED';
  createdAt: string;
  updatedAt: string;
  author: { id: string; displayName: string; avatarUrl: string | null };
  tags: NoteTag[];
}

function formatDate(dateStr: string): string {
  const d = new Date(dateStr);
  const now = new Date();
  const diffMs = now.getTime() - d.getTime();
  const diffMin = Math.floor(diffMs / 60000);
  if (diffMin < 1) return '剛剛';
  if (diffMin < 60) return `${diffMin} 分鐘前`;
  const diffHour = Math.floor(diffMin / 60);
  if (diffHour < 24) return `${diffHour} 小時前`;
  const diffDay = Math.floor(diffHour / 24);
  if (diffDay < 7) return `${diffDay} 天前`;
  return `${d.getFullYear()}/${String(d.getMonth() + 1).padStart(2, '0')}/${String(d.getDate()).padStart(2, '0')}`;
}

function getVisibilityIcon(vis: string) {
  switch (vis) {
    case 'PRIVATE':
      return <Lock size={14} />;
    case 'FAMILY':
      return <Users size={14} />;
    case 'SELECTED':
      return <UserCheck size={14} />;
    default:
      return null;
  }
}

function stripMarkdown(md: string): string {
  return md
    .replace(/#{1,6}\s/g, '')
    .replace(/[*_~`]/g, '')
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/!\[([^\]]*)\]\([^)]+\)/g, '$1')
    .replace(/>\s/g, '')
    .replace(/[-*+]\s/g, '')
    .replace(/\d+\.\s/g, '')
    .trim();
}

export default function NotesListPage() {
  const [notes, setNotes] = useState<NoteItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedTag, setSelectedTag] = useState('');
  const [statusFilter, setStatusFilter] = useState<'ALL' | 'DRAFT' | 'PUBLISHED'>('ALL');
  const [sortBy, setSortBy] = useState('updatedAt');
  const [unsyncedDrafts, setUnsyncedDrafts] = useState<LocalNoteDraft[]>([]);

  const refreshLocalDrafts = useCallback((serverNotes: NoteItem[]) => {
    const locals = listUnsyncedLocalNoteDrafts();
    const remaining: LocalNoteDraft[] = [];

    for (const draft of locals) {
      // 如果伺服器已存在內容完全相符且更新時間相近的記事（例如剛才 keepalive POST 成功入庫），自動清掉過期本機副本
      const matchedServer = serverNotes.find((n) => {
        if (draft.noteId && n.id !== draft.noteId) return false;
        const contentMatch = n.content === draft.content;
        const titleMatch = !draft.title.trim() || n.title === draft.title.trim();
        const timeDiffMs = Math.abs(new Date(n.updatedAt).getTime() - new Date(draft.updatedAt).getTime());
        return contentMatch && titleMatch && timeDiffMs < 60_000;
      });

      if (matchedServer) {
        clearLocalNoteDraft(draft.noteId);
      } else {
        remaining.push(draft);
      }
    }

    setUnsyncedDrafts(remaining);
  }, []);

  const fetchNotes = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams();
      if (searchQuery) params.set('q', searchQuery);
      if (selectedTag) params.set('tag', selectedTag);
      params.set('sort', sortBy);
      params.set('order', 'desc');

      const res = await fetch(`/api/notes?${params.toString()}`);
      if (!res.ok) throw new Error();
      const data = (await res.json()) as NoteItem[];
      setNotes(data);
      refreshLocalDrafts(data);
    } catch {
      setUnsyncedDrafts(listUnsyncedLocalNoteDrafts());
    } finally {
      setLoading(false);
    }
  }, [searchQuery, selectedTag, sortBy, refreshLocalDrafts]);

  useEffect(() => {
    fetchNotes();
  }, [fetchNotes]);

  const draftCount = notes.filter((n) => n.status === 'DRAFT').length;
  const displayedNotes = notes.filter((n) => {
    if (statusFilter === 'ALL') return true;
    const itemStatus = n.status || 'PUBLISHED';
    return itemStatus === statusFilter;
  });

  // 收集所有標籤
  const allTags = Array.from(new Set(notes.flatMap((n) => n.tags.map((t) => t.name))));

  function handleDiscardLocalDraft(noteId: string | null) {
    clearLocalNoteDraft(noteId);
    setUnsyncedDrafts((prev) => prev.filter((d) => d.noteId !== noteId));
  }

  return (
    <div className={styles.container}>
      <Link href="/profile" className={styles.backLink}>
        <ArrowLeft size={16} /> 個人檔案
      </Link>

      <div className={styles.header}>
        <div className={styles.headerRow}>
          <h1 className={styles.pageTitle}>
            📝 記事本 <HelpGuide content={notesHelp} />
          </h1>
          <Link href="/notes/new" className={styles.addBtn}>
            <Plus size={16} /> 新增記事
          </Link>
        </div>
      </div>

      {/* 未同步本機草稿恢復提醒（離線或瞬間跳脫時保留） */}
      {unsyncedDrafts.map((draft) => (
        <div key={draft.draftKey} className={styles.recoveryBanner}>
          <div className={styles.recoveryText}>
            💾 發現一則尚未同步上雲端的本機草稿：「
            {draft.title.trim() || stripMarkdown(draft.content).slice(0, 24) || '未命名草稿'}」
          </div>
          <div className={styles.recoveryActions}>
            <Link
              href={draft.noteId ? `/notes/${draft.noteId}` : '/notes/new'}
              className={styles.recoveryApplyBtn}
            >
              繼續編輯
            </Link>
            <button
              type="button"
              className={styles.recoveryDiscardBtn}
              onClick={() => handleDiscardLocalDraft(draft.noteId)}
              title="捨棄此本機草稿"
            >
              <Trash2 size={13} /> 捨棄
            </button>
          </div>
        </div>
      ))}

      {/* 工具列 */}
      <div className={styles.toolbar}>
        <div className={styles.searchBar}>
          <Search size={16} className={styles.searchIcon} />
          <input
            type="search"
            className={styles.searchInput}
            placeholder="搜尋記事…"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            aria-label="搜尋記事"
          />
        </div>
        <select
          className={styles.sortSelect}
          value={sortBy}
          onChange={(e) => setSortBy(e.target.value)}
          aria-label="排序方式"
        >
          <option value="updatedAt">依修改時間</option>
          <option value="createdAt">依建立時間</option>
          <option value="title">依標題</option>
        </select>
      </div>

      {/* 狀態與標籤篩選 */}
      <div className={styles.tagRow}>
        <button
          type="button"
          className={`${styles.tagChip} ${statusFilter === 'ALL' ? styles.tagChipActive : ''}`}
          onClick={() => setStatusFilter('ALL')}
        >
          全部 ({notes.length})
        </button>
        <button
          type="button"
          className={`${styles.tagChip} ${statusFilter === 'DRAFT' ? styles.tagChipDraftActive : ''}`}
          onClick={() => setStatusFilter(statusFilter === 'DRAFT' ? 'ALL' : 'DRAFT')}
        >
          <FileEdit size={12} /> 草稿 ({draftCount})
        </button>
        <button
          type="button"
          className={`${styles.tagChip} ${statusFilter === 'PUBLISHED' ? styles.tagChipActive : ''}`}
          onClick={() => setStatusFilter(statusFilter === 'PUBLISHED' ? 'ALL' : 'PUBLISHED')}
        >
          已發布 ({notes.length - draftCount})
        </button>

        {allTags.length > 0 && <span className={styles.filterDivider} aria-hidden="true" />}

        {allTags.map((tag) => (
          <button
            key={tag}
            type="button"
            className={`${styles.tagChip} ${selectedTag === tag ? styles.tagChipActive : ''}`}
            onClick={() => setSelectedTag(selectedTag === tag ? '' : tag)}
          >
            <Tag size={12} /> {tag}
          </button>
        ))}
      </div>

      {/* 內容 */}
      {loading ? (
        <div className={styles.loading}>載入中…</div>
      ) : displayedNotes.length === 0 ? (
        <div className={styles.emptyState}>
          <div className={styles.emptyIcon}>📝</div>
          <div className={styles.emptyText}>
            {searchQuery || selectedTag || statusFilter !== 'ALL'
              ? '找不到符合的記事'
              : '還沒有記事，開始寫第一篇吧！'}
          </div>
          {!searchQuery && !selectedTag && statusFilter === 'ALL' && (
            <Link href="/notes/new" className={styles.addBtn}>
              <Plus size={16} /> 新增記事
            </Link>
          )}
        </div>
      ) : (
        <div className={styles.grid}>
          {displayedNotes.map((note) => {
            const isDraft = note.status === 'DRAFT';
            return (
              <Link
                key={note.id}
                href={`/notes/${note.id}`}
                className={`${styles.card} ${isDraft ? styles.cardDraft : ''}`}
              >
                {note.color && (
                  <div
                    className={styles.cardColorBar}
                    style={{ backgroundColor: note.color }}
                  />
                )}
                <div className={styles.cardHeader}>
                  <div className={styles.cardTitle}>{note.title || '未命名草稿'}</div>
                  <div className={styles.cardBadges}>
                    {isDraft && (
                      <span className={styles.draftBadge} title="草稿僅自己可見，編輯後自動儲存">
                        草稿
                      </span>
                    )}
                    {note.pinned && (
                      <span className={styles.pinnedBadge} title="已置頂">
                        <Pin size={14} />
                      </span>
                    )}
                    <span
                      className={styles.visibilityIcon}
                      title={
                        isDraft
                          ? '草稿（僅自己可見）'
                          : note.visibility === 'PRIVATE'
                            ? '僅自己'
                            : note.visibility === 'FAMILY'
                              ? '全家人'
                              : '指定家人'
                      }
                    >
                      {getVisibilityIcon(isDraft ? 'PRIVATE' : note.visibility)}
                    </span>
                  </div>
                </div>

                {note.content && (
                  <div className={styles.cardPreview}>
                    {stripMarkdown(note.content).slice(0, 100)}
                  </div>
                )}

                {note.tags.length > 0 && (
                  <div className={styles.cardTags}>
                    {note.tags.slice(0, 3).map((t) => (
                      <span key={t.id} className={styles.cardTag}>
                        {t.name}
                      </span>
                    ))}
                    {note.tags.length > 3 && (
                      <span className={styles.cardTag}>+{note.tags.length - 3}</span>
                    )}
                  </div>
                )}

                <div className={styles.cardFooter}>
                  <span className={styles.cardDate}>{formatDate(note.updatedAt)}</span>
                  <span className={styles.cardAuthor}>{note.author.displayName}</span>
                </div>
              </Link>
            );
          })}
        </div>
      )}
    </div>
  );
}

