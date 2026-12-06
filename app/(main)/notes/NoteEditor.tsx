'use client';

import { useState, useEffect, useCallback, useRef } from 'react';
import { useRouter } from 'next/navigation';
import {
  ArrowLeft,
  Pin,
  Trash2,
  X,
  Check,
  Save,
  Cloud,
  CloudOff,
  RotateCcw,
  FileEdit,
  Send,
  Loader2,
  History,
  Eye,
  Columns2,
  Pencil,
  ChevronDown,
  ChevronUp,
} from 'lucide-react';
import AIAssistButton from '@/components/post/AIAssistButton';
import TextToolbar from '@/components/post/TextToolbar';
import { renderMarkdown } from '@/lib/markdown';
import {
  clearLocalNoteDraft,
  deriveDraftTitle,
  loadLocalNoteDraft,
  saveLocalNoteDraft,
  type LocalNoteDraft,
  type NoteStatusType,
  type NoteVisibilityType,
} from '@/lib/notes/draft';
import styles from './page.module.css';

interface NoteAudience {
  userId: string;
  user?: { id: string; displayName: string };
}

interface NoteTag {
  id: string;
  name: string;
}

export interface NoteData {
  id?: string;
  title: string;
  content: string;
  color: string | null;
  pinned: boolean;
  status?: NoteStatusType;
  visibility: NoteVisibilityType;
  tags: NoteTag[];
  audiences: NoteAudience[];
  authorId?: string;
  updatedAt?: string;
}

interface FamilyMember {
  id: string;
  displayName: string;
}

type SyncStatus = 'idle' | 'dirty' | 'saving' | 'saved' | 'local_only' | 'error';
type ViewMode = 'edit' | 'split' | 'preview';

interface NoteVersionItem {
  id: string;
  noteId: string;
  title: string;
  content: string;
  reason: string;
  createdAt: string;
  editedBy: {
    id: string;
    displayName: string;
    avatarUrl: string | null;
  };
}

function getVersionReasonLabel(reason: string): string {
  switch (reason) {
    case 'MANUAL':
      return '手動存檔';
    case 'PUBLISH':
      return '發布前快照';
    case 'BEFORE_RESTORE':
      return '還原前備份';
    default:
      return '自動節點';
  }
}

function formatDateTimeFull(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleString('zh-TW', {
    hour12: false,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  });
}

interface NoteSnapshot {
  title: string;
  content: string;
  color: string | null;
  pinned: boolean;
  status: NoteStatusType;
  visibility: NoteVisibilityType;
  audienceIds: string[];
  tags: string[];
}

const NOTE_COLORS = [
  '#f8e8e8', '#fcecd8', '#fdf6d0', '#e3f2e3',
  '#dceefb', '#e8dff5', '#f5e6f0', '#f0ebe3',
  '#d7ecec', '#e8e8e8',
];

function serializeSnapshot(s: NoteSnapshot): string {
  return JSON.stringify({
    title: s.title,
    content: s.content,
    color: s.color,
    pinned: s.pinned,
    status: s.status,
    visibility: s.visibility,
    audienceIds: [...s.audienceIds].sort(),
    tags: s.tags,
  });
}

function formatClockTime(iso?: string | Date | null): string {
  const d = iso ? new Date(iso) : new Date();
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleTimeString('zh-TW', { hour12: false, hour: '2-digit', minute: '2-digit', second: '2-digit' });
}

interface NoteEditorProps {
  noteData?: NoteData;
  isNew: boolean;
}

export default function NoteEditor({ noteData, isNew }: NoteEditorProps) {
  const router = useRouter();
  const initialNoteId = noteData?.id || null;
  const initialStatus: NoteStatusType = noteData?.status || (isNew ? 'DRAFT' : 'PUBLISHED');
  const initialTags = noteData?.tags?.map((t) => t.name) || [];
  const initialAudiences = noteData?.audiences?.map((a) => a.userId) || [];

  const [activeNoteId, setActiveNoteId] = useState<string | null>(initialNoteId);
  const [noteStatus, setNoteStatus] = useState<NoteStatusType>(initialStatus);
  const [title, setTitle] = useState(noteData?.title || '');
  const [content, setContent] = useState(noteData?.content || '');
  const [color, setColor] = useState<string | null>(noteData?.color || null);
  const [pinned, setPinned] = useState(noteData?.pinned || false);
  const [visibility, setVisibility] = useState<NoteVisibilityType>(
    noteData?.visibility || 'PRIVATE'
  );
  const [tags, setTags] = useState<string[]>(initialTags);
  const [tagInput, setTagInput] = useState('');
  const [audienceIds, setAudienceIds] = useState<string[]>(initialAudiences);
  const [familyMembers, setFamilyMembers] = useState<FamilyMember[]>([]);

  const [saving, setSaving] = useState(false);
  const [navigatingBack, setNavigatingBack] = useState(false);
  const [error, setError] = useState('');
  const [syncStatus, setSyncStatus] = useState<SyncStatus>(isNew ? 'idle' : 'saved');
  const [lastSavedAt, setLastSavedAt] = useState<string | null>(
    noteData?.updatedAt ? formatClockTime(noteData.updatedAt) : null
  );
  const [recoverableDraft, setRecoverableDraft] = useState<LocalNoteDraft | null>(null);
  const [restoredFromNewLocal, setRestoredFromNewLocal] = useState(false);
  const [currentUserId, setCurrentUserId] = useState<string | null>(null);

  // Markdown 檢視模式與版本紀錄
  const [viewMode, setViewMode] = useState<ViewMode>('edit');
  const [versions, setVersions] = useState<NoteVersionItem[]>([]);
  const [versionsOpen, setVersionsOpen] = useState(false);
  const [versionsLoading, setVersionsLoading] = useState(false);
  const [versionsError, setVersionsError] = useState('');
  const [previewVersionId, setPreviewVersionId] = useState<string | null>(null);
  const [restoringVersionId, setRestoringVersionId] = useState<string | null>(null);

  const isAuthor = isNew || (!!currentUserId && noteData?.authorId === currentUserId);

  // Refs 供非同步儲存、unload flush、競態保護讀取最新狀態
  const contentRef = useRef<HTMLTextAreaElement>(null);
  const versionsSectionRef = useRef<HTMLDivElement>(null);
  const activeNoteIdRef = useRef<string | null>(initialNoteId);
  const isAuthorRef = useRef<boolean>(isNew);
  const hasUserEditedRef = useRef<boolean>(false);
  const autoSaveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const inFlightSaveRef = useRef<Promise<string | null> | null>(null);

  const initialSnapshotRef = useRef<NoteSnapshot>({
    title: noteData?.title || '',
    content: noteData?.content || '',
    color: noteData?.color || null,
    pinned: noteData?.pinned || false,
    status: initialStatus,
    visibility: noteData?.visibility || 'PRIVATE',
    audienceIds: initialAudiences,
    tags: initialTags,
  });

  const latestSnapshotRef = useRef<NoteSnapshot>({ ...initialSnapshotRef.current });
  const lastSyncedHashRef = useRef<string>(
    isNew ? '' : serializeSnapshot(initialSnapshotRef.current)
  );

  useEffect(() => {
    isAuthorRef.current = isAuthor;
    // 若確認為他人分享的唯讀記事，自動切換至渲染預覽模式方便閱讀
    if (!isNew && currentUserId && noteData?.authorId && noteData.authorId !== currentUserId) {
      setViewMode('preview');
    }
  }, [isAuthor, isNew, currentUserId, noteData?.authorId]);

  useEffect(() => {
    activeNoteIdRef.current = activeNoteId;
  }, [activeNoteId]);

  useEffect(() => {
    latestSnapshotRef.current = {
      title,
      content,
      color,
      pinned,
      status: noteStatus,
      visibility,
      audienceIds,
      tags,
    };
  }, [title, content, color, pinned, noteStatus, visibility, audienceIds, tags]);

  // 取得當前使用者 ID 與家庭成員
  useEffect(() => {
    fetch('/api/me')
      .then((r) => r.json())
      .then((u) => setCurrentUserId(u.id))
      .catch(() => {});

    fetch('/api/family/members')
      .then((r) => r.json())
      .then((data) => {
        if (Array.isArray(data)) {
          setFamilyMembers(
            data.map((u: { id: string; displayName: string }) => ({
              id: u.id,
              displayName: u.displayName,
            }))
          );
        }
      })
      .catch(() => {});
  }, []);

  // 掛載時檢查是否有未同步的本機草稿可還原
  useEffect(() => {
    const localDraft = loadLocalNoteDraft(initialNoteId);
    if (!localDraft || localDraft.synced) return;

    const hasMeaningfulContent = Boolean(
      localDraft.title.trim() || localDraft.content.trim() || localDraft.tags.length > 0
    );
    if (!hasMeaningfulContent) {
      clearLocalNoteDraft(initialNoteId);
      return;
    }

    if (isNew) {
      // 新建模式：直接自動恢復未同步的新草稿，並提供「清空重寫」提示，體驗如 Google Keep/Docs
      setTitle(localDraft.title);
      setContent(localDraft.content);
      setColor(localDraft.color);
      setPinned(localDraft.pinned);
      setVisibility(localDraft.visibility);
      setAudienceIds(localDraft.audienceIds);
      setTags(localDraft.tags);
      hasUserEditedRef.current = true;
      setSyncStatus('dirty');
      setRestoredFromNewLocal(true);
    } else if (noteData) {
      const serverHash = serializeSnapshot(initialSnapshotRef.current);
      const localHash = serializeSnapshot({
        title: localDraft.title,
        content: localDraft.content,
        color: localDraft.color,
        pinned: localDraft.pinned,
        status: localDraft.status || initialStatus,
        visibility: localDraft.visibility,
        audienceIds: localDraft.audienceIds,
        tags: localDraft.tags,
      });
      if (serverHash !== localHash) {
        setRecoverableDraft(localDraft);
      } else {
        clearLocalNoteDraft(initialNoteId);
      }
    }
  }, [initialNoteId, isNew, noteData, initialStatus]);

  const hasAnyContent = useCallback((snap: NoteSnapshot) => {
    return Boolean(snap.title.trim() || snap.content.trim() || snap.tags.length > 0);
  }, []);

  // 寫入本機備援
  const persistLocalBackup = useCallback((snap: NoteSnapshot, synced: boolean) => {
    const currentId = activeNoteIdRef.current;
    saveLocalNoteDraft({
      draftKey: currentId || 'new',
      noteId: currentId,
      status: snap.status,
      title: snap.title,
      content: snap.content,
      color: snap.color,
      pinned: snap.pinned,
      visibility: snap.visibility,
      audienceIds: snap.audienceIds,
      tags: snap.tags,
      updatedAt: new Date().toISOString(),
      synced,
    });
  }, []);

  // 雲端儲存核心（具備單飛鎖、新建無縫轉 PATCH、錯誤降級本機備援）
  const saveToCloud = useCallback(
    async (options?: {
      targetStatus?: NoteStatusType;
      silent?: boolean;
      versionReason?: 'AUTO' | 'MANUAL' | 'PUBLISH';
    }): Promise<string | null> => {
      if (!isAuthorRef.current) return activeNoteIdRef.current;

      // 若有請求正在執行，先等待完成再評估是否需要補發
      if (inFlightSaveRef.current) {
        await inFlightSaveRef.current;
      }

      const snap: NoteSnapshot = {
        ...latestSnapshotRef.current,
        status: options?.targetStatus ?? latestSnapshotRef.current.status,
      };

      const currentId = activeNoteIdRef.current;
      if (!currentId && !hasAnyContent(snap)) {
        return null;
      }

      const targetHash = serializeSnapshot(snap);
      if (currentId && targetHash === lastSyncedHashRef.current && !options?.targetStatus) {
        setSyncStatus('saved');
        return currentId;
      }

      const run = async (): Promise<string | null> => {
        setSyncStatus('saving');
        if (!options?.silent) setError('');

        const payloadTitle =
          snap.status === 'DRAFT'
            ? deriveDraftTitle(snap.title, snap.content)
            : snap.title.trim() || deriveDraftTitle('', snap.content);

        const bodyPayload = {
          title: payloadTitle,
          content: snap.content,
          color: snap.color,
          pinned: snap.pinned,
          status: snap.status,
          visibility: snap.visibility,
          audienceIds: snap.audienceIds,
          tags: snap.tags,
          ...(currentId ? { versionReason: options?.versionReason ?? 'AUTO' } : {}),
        };

        try {
          const res = currentId
            ? await fetch(`/api/notes/${currentId}`, {
                method: 'PATCH',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(bodyPayload),
              })
            : await fetch('/api/notes', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(bodyPayload),
              });

          if (!res.ok) {
            const errData = await res.json().catch(() => ({}));
            throw new Error(errData.error || '儲存失敗');
          }

          const saved = await res.json();
          const savedId = saved.id as string;

          // 如果是第一次自動建立草稿，平滑更新 activeNoteId 與網址列（不重新載入頁面）
          if (!currentId && savedId) {
            clearLocalNoteDraft(null);
            activeNoteIdRef.current = savedId;
            setActiveNoteId(savedId);
            if (typeof window !== 'undefined') {
              window.history.replaceState(null, '', `/notes/${savedId}`);
            }
          }

          clearLocalNoteDraft(savedId);
          lastSyncedHashRef.current = targetHash;

          // 若請求期間使用者又打了新字，標記為 dirty；否則標記已同步
          const latestHashNow = serializeSnapshot({
            ...latestSnapshotRef.current,
            status: snap.status,
          });
          if (latestHashNow !== targetHash) {
            setSyncStatus('dirty');
          } else {
            setSyncStatus('saved');
            setLastSavedAt(formatClockTime(saved.updatedAt));
          }

          return savedId;
        } catch (err) {
          // 網路錯誤時確保本機暫存存在
          persistLocalBackup(snap, false);
          setSyncStatus('local_only');
          if (!options?.silent) {
            setError(err instanceof Error ? err.message : '雲端同步失敗，已暫存於本機');
          }
          return null;
        }
      };

      const promise = run();
      inFlightSaveRef.current = promise;
      try {
        const resultId = await promise;
        return resultId;
      } finally {
        if (inFlightSaveRef.current === promise) {
          inFlightSaveRef.current = null;
        }
      }
    },
    [hasAnyContent, persistLocalBackup]
  );

  // 欄位變更後：立即寫入本機暫存 + 1 秒防抖同步雲端
  useEffect(() => {
    if (!isAuthor || !hasUserEditedRef.current) return;

    const snap = latestSnapshotRef.current;
    const currentHash = serializeSnapshot(snap);

    if (activeNoteIdRef.current && currentHash === lastSyncedHashRef.current) {
      clearLocalNoteDraft(activeNoteIdRef.current);
      setSyncStatus('saved');
      return;
    }

    if (!activeNoteIdRef.current && !hasAnyContent(snap)) {
      clearLocalNoteDraft(null);
      setSyncStatus('idle');
      return;
    }

    persistLocalBackup(snap, false);
    setSyncStatus('dirty');

    if (autoSaveTimerRef.current) clearTimeout(autoSaveTimerRef.current);
    autoSaveTimerRef.current = setTimeout(() => {
      void saveToCloud({ silent: true });
    }, 1000);

    return () => {
      if (autoSaveTimerRef.current) clearTimeout(autoSaveTimerRef.current);
    };
  }, [
    title,
    content,
    color,
    pinned,
    noteStatus,
    visibility,
    audienceIds,
    tags,
    isAuthor,
    hasAnyContent,
    persistLocalBackup,
    saveToCloud,
  ]);

  // Keepalive 緊急補送（切換背景 / 關閉分頁 / 切換路由卸載時保護最後幾百毫秒的輸入）
  const flushKeepaliveOnExit = useCallback(() => {
    if (!isAuthorRef.current || !hasUserEditedRef.current) return;
    const snap = latestSnapshotRef.current;
    const currentId = activeNoteIdRef.current;
    const currentHash = serializeSnapshot(snap);

    if (!currentId && !hasAnyContent(snap)) return;
    if (currentId && currentHash === lastSyncedHashRef.current) return;

    persistLocalBackup(snap, false);

    if (autoSaveTimerRef.current) {
      clearTimeout(autoSaveTimerRef.current);
      autoSaveTimerRef.current = null;
    }

    const payloadTitle =
      snap.status === 'DRAFT'
        ? deriveDraftTitle(snap.title, snap.content)
        : snap.title.trim() || deriveDraftTitle('', snap.content);

    const url = currentId ? `/api/notes/${currentId}` : '/api/notes';
    const method = currentId ? 'PATCH' : 'POST';

    try {
      void fetch(url, {
        method,
        headers: { 'Content-Type': 'application/json' },
        keepalive: true,
        body: JSON.stringify({
          title: payloadTitle,
          content: snap.content,
          color: snap.color,
          pinned: snap.pinned,
          status: snap.status,
          visibility: snap.visibility,
          audienceIds: snap.audienceIds,
          tags: snap.tags,
        }),
      });
    } catch {
      // ignore keepalive failure; localStorage backup remains intact
    }
  }, [hasAnyContent, persistLocalBackup]);

  // 頁面生命週期監聽：visibilitychange / pagehide / beforeunload / unmount
  useEffect(() => {
    const handleVisibilityChange = () => {
      if (document.visibilityState === 'hidden') {
        flushKeepaliveOnExit();
      }
    };

    const handlePageHide = () => {
      flushKeepaliveOnExit();
    };

    const handleBeforeUnload = (e: BeforeUnloadEvent) => {
      if (!isAuthorRef.current || !hasUserEditedRef.current) return;
      const snap = latestSnapshotRef.current;
      const currentId = activeNoteIdRef.current;
      const hasPending =
        (!currentId && hasAnyContent(snap)) ||
        (!!currentId && serializeSnapshot(snap) !== lastSyncedHashRef.current);
      if (hasPending) {
        flushKeepaliveOnExit();
        e.preventDefault();
        e.returnValue = '';
      }
    };

    document.addEventListener('visibilitychange', handleVisibilityChange);
    window.addEventListener('pagehide', handlePageHide);
    window.addEventListener('beforeunload', handleBeforeUnload);

    return () => {
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      window.removeEventListener('pagehide', handlePageHide);
      window.removeEventListener('beforeunload', handleBeforeUnload);
      flushKeepaliveOnExit();
    };
  }, [flushKeepaliveOnExit, hasAnyContent]);

  // 載入歷史版本
  const fetchVersions = useCallback(async (targetId?: string | null) => {
    const id = targetId ?? activeNoteIdRef.current;
    if (!id) return;
    setVersionsLoading(true);
    setVersionsError('');
    try {
      const res = await fetch(`/api/notes/${id}/versions`);
      if (!res.ok) {
        const errData = await res.json().catch(() => ({}));
        throw new Error(errData.error || '載入歷史版本失敗');
      }
      const data = await res.json();
      setVersions(data.versions || []);
    } catch (err) {
      setVersionsError(err instanceof Error ? err.message : '載入歷史版本失敗');
    } finally {
      setVersionsLoading(false);
    }
  }, []);

  function handleToggleVersions(scrollToSection = false) {
    const nextOpen = scrollToSection ? true : !versionsOpen;
    setVersionsOpen(nextOpen);
    if (nextOpen && activeNoteIdRef.current) {
      void fetchVersions(activeNoteIdRef.current);
      if (scrollToSection) {
        requestAnimationFrame(() => {
          versionsSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
        });
      }
    }
  }

  async function handleRestoreVersion(version: NoteVersionItem) {
    const targetId = activeNoteIdRef.current;
    if (!targetId) return;
    if (
      !confirm(
        `確定要還原至「${formatDateTimeFull(version.createdAt)}」的版本嗎？\n系統會自動先替您備份目前的內容，隨時可再還原回來。`
      )
    ) {
      return;
    }

    setRestoringVersionId(version.id);
    setError('');
    try {
      if (autoSaveTimerRef.current) clearTimeout(autoSaveTimerRef.current);
      const res = await fetch(`/api/notes/${targetId}/versions`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ versionId: version.id }),
      });
      if (!res.ok) {
        const errData = await res.json().catch(() => ({}));
        throw new Error(errData.error || '還原失敗');
      }
      const restored = await res.json();
      const restoredSnap: NoteSnapshot = {
        ...latestSnapshotRef.current,
        title: restored.title,
        content: restored.content,
      };
      setTitle(restored.title);
      setContent(restored.content);
      latestSnapshotRef.current = restoredSnap;
      initialSnapshotRef.current = { ...restoredSnap };
      lastSyncedHashRef.current = serializeSnapshot(restoredSnap);
      hasUserEditedRef.current = false;
      clearLocalNoteDraft(targetId);
      setSyncStatus('saved');
      setLastSavedAt(formatClockTime(restored.updatedAt));
      setPreviewVersionId(null);
      await fetchVersions(targetId);
    } catch (err) {
      setError(err instanceof Error ? err.message : '還原版本失敗');
    } finally {
      setRestoringVersionId(null);
    }
  }

  // 快捷鍵 Ctrl+S / Cmd+S 立即儲存
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.isComposing || e.keyCode === 229) return;
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
        e.preventDefault();
        if (!isAuthorRef.current) return;
        hasUserEditedRef.current = true;
        if (autoSaveTimerRef.current) clearTimeout(autoSaveTimerRef.current);
        void saveToCloud({ silent: false, versionReason: 'MANUAL' }).then((savedId) => {
          if (savedId && versionsOpen) void fetchVersions(savedId);
        });
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [saveToCloud, versionsOpen, fetchVersions]);

  // 標記使用者主動編輯
  function markEdited() {
    hasUserEditedRef.current = true;
  }

  // 安全返回記事本列表（先同步完未儲存的資料再跳轉）
  async function handleBackToList() {
    if (navigatingBack) return;
    setNavigatingBack(true);
    try {
      if (autoSaveTimerRef.current) clearTimeout(autoSaveTimerRef.current);
      if (isAuthorRef.current && hasUserEditedRef.current) {
        await saveToCloud({ silent: true, versionReason: 'AUTO' });
      }
    } finally {
      router.push('/notes');
    }
  }

  // 手動存為草稿並返回列表
  async function handleSaveDraftAndLeave() {
    if (!hasAnyContent(latestSnapshotRef.current)) {
      setError('請先輸入標題或內容再儲存草稿');
      return;
    }
    setSaving(true);
    setError('');
    hasUserEditedRef.current = true;
    setNoteStatus('DRAFT');
    if (autoSaveTimerRef.current) clearTimeout(autoSaveTimerRef.current);
    const savedId = await saveToCloud({ targetStatus: 'DRAFT', silent: false, versionReason: 'MANUAL' });
    setSaving(false);
    if (savedId) {
      router.push('/notes');
    }
  }

  // 儲存並發布（或更新已發布記事）
  async function handlePublishOrSave() {
    if (!title.trim() && !content.trim()) {
      setError('請輸入標題或內容');
      return;
    }

    const finalTitle = title.trim() || deriveDraftTitle('', content);
    if (finalTitle !== title) {
      setTitle(finalTitle);
      latestSnapshotRef.current = { ...latestSnapshotRef.current, title: finalTitle };
    }

    const wasDraft = noteStatus === 'DRAFT';
    setSaving(true);
    setError('');
    hasUserEditedRef.current = true;
    setNoteStatus('PUBLISHED');
    latestSnapshotRef.current = { ...latestSnapshotRef.current, status: 'PUBLISHED' };
    if (autoSaveTimerRef.current) clearTimeout(autoSaveTimerRef.current);

    const savedId = await saveToCloud({
      targetStatus: 'PUBLISHED',
      silent: false,
      versionReason: wasDraft ? 'PUBLISH' : 'MANUAL',
    });
    setSaving(false);

    if (savedId) {
      if (isNew) setActiveNoteId(savedId);
      if (versionsOpen) void fetchVersions(savedId);
    }
  }

  // 將已發布記事轉回私人草稿
  async function handleConvertToDraft() {
    setSaving(true);
    setError('');
    hasUserEditedRef.current = true;
    setNoteStatus('DRAFT');
    latestSnapshotRef.current = { ...latestSnapshotRef.current, status: 'DRAFT' };
    if (autoSaveTimerRef.current) clearTimeout(autoSaveTimerRef.current);
    const savedId = await saveToCloud({ targetStatus: 'DRAFT', silent: false, versionReason: 'MANUAL' });
    setSaving(false);
    if (savedId && versionsOpen) void fetchVersions(savedId);
  }

  // 還原進入編輯頁前的原始內容（防止誤刪後被自動儲存覆蓋）
  async function handleRevertToInitial() {
    if (!confirm('確定要捨棄本次所有編輯，還原成開啟此記事時的原始內容嗎？')) return;
    const orig = initialSnapshotRef.current;
    setTitle(orig.title);
    setContent(orig.content);
    setColor(orig.color);
    setPinned(orig.pinned);
    setNoteStatus(orig.status);
    setVisibility(orig.visibility);
    setAudienceIds(orig.audienceIds);
    setTags(orig.tags);
    latestSnapshotRef.current = { ...orig };
    if (autoSaveTimerRef.current) clearTimeout(autoSaveTimerRef.current);

    if (activeNoteIdRef.current) {
      await saveToCloud({ targetStatus: orig.status, silent: false });
    } else {
      clearLocalNoteDraft(null);
      hasUserEditedRef.current = false;
      setSyncStatus('idle');
    }
  }

  // 還原 / 捨棄本機恢復橫幅
  function handleApplyRecoverableDraft() {
    if (!recoverableDraft) return;
    setTitle(recoverableDraft.title);
    setContent(recoverableDraft.content);
    setColor(recoverableDraft.color);
    setPinned(recoverableDraft.pinned);
    setNoteStatus(recoverableDraft.status || initialStatus);
    setVisibility(recoverableDraft.visibility);
    setAudienceIds(recoverableDraft.audienceIds);
    setTags(recoverableDraft.tags);
    hasUserEditedRef.current = true;
    setRecoverableDraft(null);
    setSyncStatus('dirty');
  }

  function handleDiscardRecoverableDraft() {
    clearLocalNoteDraft(initialNoteId);
    setRecoverableDraft(null);
    if (restoredFromNewLocal) {
      setTitle('');
      setContent('');
      setColor(null);
      setPinned(false);
      setVisibility('PRIVATE');
      setAudienceIds([]);
      setTags([]);
      hasUserEditedRef.current = false;
      setRestoredFromNewLocal(false);
      setSyncStatus('idle');
    }
  }

  async function handleDelete() {
    const targetId = activeNoteIdRef.current;
    if (!targetId) {
      clearLocalNoteDraft(null);
      router.push('/notes');
      return;
    }
    if (!confirm('確定要刪除此記事嗎？此操作無法復原。')) return;
    try {
      if (autoSaveTimerRef.current) clearTimeout(autoSaveTimerRef.current);
      const res = await fetch(`/api/notes/${targetId}`, { method: 'DELETE' });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data.error || '刪除失敗');
      }
      clearLocalNoteDraft(targetId);
      hasUserEditedRef.current = false;
      router.push('/notes');
    } catch (err) {
      setError(err instanceof Error ? err.message : '刪除失敗');
    }
  }

  function handleTagKeyDown(e: React.KeyboardEvent<HTMLInputElement>) {
    if (((e.key === 'Enter' && !e.nativeEvent.isComposing && e.keyCode !== 229) || e.key === ',') && tagInput.trim()) {
      e.preventDefault();
      const newTag = tagInput.trim().replace(/,/g, '');
      if (newTag && !tags.includes(newTag) && tags.length < 20) {
        markEdited();
        setTags([...tags, newTag]);
      }
      setTagInput('');
    } else if (e.key === 'Backspace' && !tagInput && tags.length > 0) {
      markEdited();
      setTags(tags.slice(0, -1));
    }
  }

  function toggleAudience(userId: string) {
    markEdited();
    setAudienceIds((prev) =>
      prev.includes(userId) ? prev.filter((id) => id !== userId) : [...prev, userId]
    );
  }

  const isChangedFromInitial =
    !isNew &&
    serializeSnapshot({
      title,
      content,
      color,
      pinned,
      status: noteStatus,
      visibility,
      audienceIds,
      tags,
    }) !== serializeSnapshot(initialSnapshotRef.current);

  return (
    <div className={styles.container}>
      <button
        type="button"
        onClick={handleBackToList}
        disabled={navigatingBack}
        className={styles.backLinkBtn}
      >
        <ArrowLeft size={16} /> {navigatingBack ? '正在同步並返回…' : '記事本'}
      </button>

      {/* 頂部黏著式狀態列（類似 Google Docs / Keep 即時雲端儲存狀態） */}
      <div className={styles.stickyStatusBar}>
        <div className={styles.statusBarLeft}>
          <h1 className={styles.pageTitle} style={{ fontSize: 'var(--font-size-xl)', margin: 0 }}>
            {activeNoteId ? '📝 編輯記事' : '📝 新增記事'}
          </h1>
          <span
            className={`${styles.statusPill} ${
              noteStatus === 'DRAFT' ? styles.statusPillDraft : styles.statusPillPublished
            }`}
          >
            {noteStatus === 'DRAFT' ? '草稿（僅自己可見）' : '已發布'}
          </span>
        </div>

        <div className={styles.statusBarRight} role="status" aria-live="polite">
          {isAuthor && (
            <>
              {syncStatus === 'saving' && (
                <span className={`${styles.syncIndicator} ${styles.syncSaving}`}>
                  <Loader2 size={14} className={styles.spinIcon} /> 正在儲存草稿…
                </span>
              )}
              {syncStatus === 'dirty' && (
                <span className={`${styles.syncIndicator} ${styles.syncDirty}`}>
                  <FileEdit size={14} /> 編輯中（本機已暫存）
                </span>
              )}
              {syncStatus === 'saved' && (
                <span className={`${styles.syncIndicator} ${styles.syncSaved}`}>
                  <Cloud size={14} />
                  {lastSavedAt ? `已儲存於雲端 ${lastSavedAt}` : '已儲存於雲端'}
                </span>
              )}
              {(syncStatus === 'local_only' || syncStatus === 'error') && (
                <span className={`${styles.syncIndicator} ${styles.syncOffline}`}>
                  <CloudOff size={14} /> 已暫存於本機
                  <button
                    type="button"
                    className={styles.retrySyncBtn}
                    onClick={() => void saveToCloud({ silent: false })}
                  >
                    重試同步
                  </button>
                </span>
              )}
              {syncStatus === 'idle' && (
                <span className={styles.syncIndicator}>
                  <Cloud size={14} /> 輸入內容即自動儲存草稿
                </span>
              )}
            </>
          )}

          {isChangedFromInitial && isAuthor && (
            <button
              type="button"
              className={styles.revertBtn}
              onClick={handleRevertToInitial}
              title="還原成剛打開此記事時的內容"
            >
              <RotateCcw size={13} /> 還原編輯前
            </button>
          )}

          {activeNoteId && (
            <button
              type="button"
              className={`${styles.revertBtn} ${versionsOpen ? styles.revertBtnActive : ''}`}
              onClick={() => handleToggleVersions(true)}
              title="查看或還原雲端歷史版本"
            >
              <History size={13} /> 歷史版本
            </button>
          )}
        </div>
      </div>

      {/* 恢復本機草稿提醒橫幅（編輯既有記事時發現較新的未同步內容） */}
      {recoverableDraft && (
        <div className={styles.recoveryBanner}>
          <div className={styles.recoveryText}>
            💾 偵測到本機留有較新的未同步編輯內容（{formatClockTime(recoverableDraft.updatedAt)}），是否還原？
          </div>
          <div className={styles.recoveryActions}>
            <button type="button" className={styles.recoveryApplyBtn} onClick={handleApplyRecoverableDraft}>
              還原內容
            </button>
            <button type="button" className={styles.recoveryDiscardBtn} onClick={handleDiscardRecoverableDraft}>
              捨棄
            </button>
          </div>
        </div>
      )}

      {/* 新建模式自動帶入上次未同步草稿提醒 */}
      {restoredFromNewLocal && !activeNoteId && (
        <div className={styles.recoveryBanner}>
          <div className={styles.recoveryText}>
            ✨ 已自動替您帶回剛才未上傳的編輯草稿，避免內容遺失。
          </div>
          <div className={styles.recoveryActions}>
            <button type="button" className={styles.recoveryDiscardBtn} onClick={handleDiscardRecoverableDraft}>
              清空重寫
            </button>
          </div>
        </div>
      )}

      {error && <div className={styles.error}>{error}</div>}

      <div className={styles.formCard} style={color ? { borderTop: `4px solid ${color}` } : undefined}>
        {/* 標題 */}
        <div className={styles.formGroup}>
          <label className={styles.formLabel} htmlFor="note-title-input">
            標題（草稿時可留空，系統會自動抓取內容摘要）
          </label>
          <div className={styles.fieldRow}>
            <input
              id="note-title-input"
              name="title"
              type="text"
              className={styles.formInput}
              placeholder="記事標題"
              value={title}
              onChange={(e) => {
                markEdited();
                setTitle(e.target.value);
              }}
              maxLength={200}
              disabled={!isAuthor}
            />
            <AIAssistButton
              text={title}
              onApply={(t) => {
                markEdited();
                setTitle(t);
              }}
              fieldType="title"
              context={{ title, body: content }}
            />
          </div>
        </div>

        {/* 內容（支援 Markdown 工具列 + 編輯 / 並排 / 預覽切換） */}
        <div className={styles.formGroup}>
          <div className={styles.contentHeaderRow}>
            <label className={styles.formLabel} htmlFor="note-content-input">
              內容（支援 Markdown ・ 每停頓 1 秒自動存檔 ・ Ctrl+S）
            </label>
            {isAuthor && (
              <div className={styles.viewModeGroup} role="group" aria-label="Markdown 檢視模式">
                <button
                  type="button"
                  className={`${styles.viewModeBtn} ${viewMode === 'edit' ? styles.viewModeBtnActive : ''}`}
                  aria-pressed={viewMode === 'edit'}
                  onClick={() => setViewMode('edit')}
                >
                  <Pencil size={13} /> 編輯
                </button>
                <button
                  type="button"
                  className={`${styles.viewModeBtn} ${viewMode === 'split' ? styles.viewModeBtnActive : ''}`}
                  aria-pressed={viewMode === 'split'}
                  onClick={() => setViewMode('split')}
                >
                  <Columns2 size={13} /> 並排
                </button>
                <button
                  type="button"
                  className={`${styles.viewModeBtn} ${viewMode === 'preview' ? styles.viewModeBtnActive : ''}`}
                  aria-pressed={viewMode === 'preview'}
                  onClick={() => setViewMode('preview')}
                >
                  <Eye size={13} /> 預覽
                </button>
              </div>
            )}
          </div>

          {isAuthor && viewMode !== 'preview' && (
            <TextToolbar
              textareaRef={contentRef}
              body={content}
              onBodyChange={(newBody) => {
                markEdited();
                setContent(newBody);
              }}
              extra={
                <AIAssistButton
                  text={content}
                  onApply={(c) => {
                    markEdited();
                    setContent(c);
                  }}
                  fieldType="body"
                  context={{ title, body: content }}
                />
              }
            />
          )}

          <div className={viewMode === 'split' ? styles.editorSplitGrid : undefined}>
            {viewMode !== 'preview' && (
              <textarea
                ref={contentRef}
                id="note-content-input"
                name="content"
                className={styles.formTextarea}
                placeholder="開始記錄靈感、待辦或生活筆記…（隨時離線或跳脫都會自動保留）"
                value={content}
                onChange={(e) => {
                  markEdited();
                  setContent(e.target.value);
                }}
                disabled={!isAuthor}
              />
            )}

            {(viewMode === 'preview' || viewMode === 'split') && (
              <div className={styles.markdownPreviewBox} aria-label="Markdown 即時預覽">
                {content.trim() ? (
                  <div
                    className={styles.markdownPreviewContent}
                    dangerouslySetInnerHTML={{ __html: renderMarkdown(content) }}
                  />
                ) : (
                  <div className={styles.markdownPreviewEmpty}>
                    尚未輸入內容，於左側編輯即可即時預覽排版效果
                  </div>
                )}
              </div>
            )}
          </div>
        </div>

        {/* 分享設定 */}
        <div className={styles.formGroup}>
          <span className={styles.formLabel}>
            可見範圍{noteStatus === 'DRAFT' ? '（草稿期間僅自己可見，發布後才會分享給家人）' : ''}
          </span>
          <div className={styles.visibilityGroup}>
            {([
              { value: 'PRIVATE', label: '🔒 僅自己' },
              { value: 'FAMILY', label: '👨‍👩‍👧‍👦 全家人' },
              { value: 'SELECTED', label: '👥 指定家人' },
            ] as const).map((opt) => (
              <button
                key={opt.value}
                type="button"
                className={`${styles.visibilityOption} ${visibility === opt.value ? styles.visibilityOptionActive : ''}`}
                onClick={() => {
                  if (!isAuthor) return;
                  markEdited();
                  setVisibility(opt.value);
                }}
                disabled={!isAuthor}
              >
                {opt.label}
              </button>
            ))}
          </div>
          {visibility === 'SELECTED' && (
            <div className={styles.memberList}>
              {familyMembers
                .filter((m) => m.id !== currentUserId)
                .map((m) => (
                  <label key={m.id} className={styles.memberItem}>
                    <input
                      type="checkbox"
                      checked={audienceIds.includes(m.id)}
                      onChange={() => toggleAudience(m.id)}
                      disabled={!isAuthor}
                    />
                    {m.displayName}
                  </label>
                ))}
            </div>
          )}
        </div>

        {/* 背景色 */}
        <div className={styles.formGroup}>
          <span className={styles.formLabel}>背景色</span>
          <div className={styles.colorPicker}>
            <button
              type="button"
              className={`${styles.colorDotNone} ${!color ? styles.colorDotNoneActive : ''}`}
              onClick={() => {
                if (!isAuthor) return;
                markEdited();
                setColor(null);
              }}
              title="無背景色"
              disabled={!isAuthor}
            >
              <X size={12} />
            </button>
            {NOTE_COLORS.map((c) => (
              <button
                key={c}
                type="button"
                className={`${styles.colorDot} ${color === c ? styles.colorDotActive : ''}`}
                style={{ backgroundColor: c }}
                onClick={() => {
                  if (!isAuthor) return;
                  markEdited();
                  setColor(c);
                }}
                title={c}
                disabled={!isAuthor}
              >
                {color === c && (
                  <Check
                    size={12}
                    style={{
                      color: '#333',
                      position: 'absolute',
                      top: '50%',
                      left: '50%',
                      transform: 'translate(-50%, -50%)',
                    }}
                  />
                )}
              </button>
            ))}
          </div>
        </div>

        {/* 標籤 */}
        <div className={styles.formGroup}>
          <label className={styles.formLabel} htmlFor="note-tag-input">標籤</label>
          <div className={styles.tagsInputWrap}>
            {tags.map((tag) => (
              <span key={tag} className={styles.tagBadge}>
                {tag}
                {isAuthor && (
                  <button
                    type="button"
                    className={styles.tagRemove}
                    onClick={() => {
                      markEdited();
                      setTags(tags.filter((t) => t !== tag));
                    }}
                  >
                    <X size={12} />
                  </button>
                )}
              </span>
            ))}
            {isAuthor && (
              <input
                id="note-tag-input"
                type="text"
                className={styles.tagInput}
                placeholder={tags.length === 0 ? '輸入標籤，按 Enter 新增' : ''}
                value={tagInput}
                onChange={(e) => setTagInput(e.target.value)}
                onKeyDown={handleTagKeyDown}
              />
            )}
          </div>
        </div>

        {/* 置頂 */}
        {isAuthor && (
          <div className={styles.formGroup}>
            <button
              type="button"
              className={`${styles.pinToggle} ${pinned ? styles.pinToggleActive : ''}`}
              onClick={() => {
                markEdited();
                setPinned(!pinned);
              }}
            >
              <Pin size={14} />
              {pinned ? '已置頂' : '置頂'}
            </button>
          </div>
        )}
      </div>

      {/* 底部操作按鈕 */}
      <div className={styles.actionRow}>
        <div className={styles.actionRowLeft}>
          {isAuthor && (activeNoteId || hasAnyContent(latestSnapshotRef.current)) && (
            <button
              type="button"
              className={styles.btnDelete}
              onClick={handleDelete}
            >
              <Trash2 size={14} /> {activeNoteId ? '刪除記事' : '捨棄草稿'}
            </button>
          )}
        </div>

        {isAuthor && (
          <div className={styles.actionRowRight}>
            {noteStatus === 'DRAFT' ? (
              <>
                <button
                  type="button"
                  className={styles.btnSecondary}
                  onClick={handleSaveDraftAndLeave}
                  disabled={saving || !hasAnyContent(latestSnapshotRef.current)}
                >
                  <Save size={14} /> 存為草稿並返回
                </button>
                <button
                  type="button"
                  className={styles.btnSave}
                  onClick={handlePublishOrSave}
                  disabled={saving || (!title.trim() && !content.trim())}
                >
                  <Send size={14} />
                  {saving ? '發布中…' : '完成並發布'}
                </button>
              </>
            ) : (
              <>
                <button
                  type="button"
                  className={styles.btnSecondary}
                  onClick={handleConvertToDraft}
                  disabled={saving}
                  title="改為僅自己可見的草稿狀態"
                >
                  <FileEdit size={14} /> 轉為草稿
                </button>
                <button
                  type="button"
                  className={styles.btnSave}
                  onClick={handlePublishOrSave}
                  disabled={saving || (!title.trim() && !content.trim())}
                >
                  <Save size={14} />
                  {saving ? '儲存中…' : '立即儲存'}
                </button>
              </>
            )}
          </div>
        )}
      </div>

      {/* 記事歷史版本紀錄卡片 */}
      {activeNoteId && (
        <div ref={versionsSectionRef} className={styles.versionsCard}>
          <button
            type="button"
            className={styles.versionsHeaderBtn}
            onClick={() => handleToggleVersions(false)}
            aria-expanded={versionsOpen}
          >
            <span className={styles.versionsHeaderTitle}>
              <History size={16} />
              歷史版本紀錄
              {versions.length > 0 && <span className={styles.versionCount}>({versions.length})</span>}
            </span>
            <span className={styles.versionsToggleIcon}>
              {versionsOpen ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
            </span>
          </button>

          {versionsOpen && (
            <div className={styles.versionsBody}>
              {versionsLoading ? (
                <div className={styles.versionsEmpty}>載入歷史版本中…</div>
              ) : versionsError ? (
                <div className={styles.error}>{versionsError}</div>
              ) : versions.length === 0 ? (
                <div className={styles.versionsEmpty}>
                  尚無歷史快照（點擊手動儲存、發布或持續編輯每 3 分鐘會自動保留一份歷史節點）
                </div>
              ) : (
                <div className={styles.versionsList}>
                  {versions.map((v) => {
                    const isPreviewing = previewVersionId === v.id;
                    const isRestoring = restoringVersionId === v.id;
                    return (
                      <div key={v.id} className={styles.versionItem}>
                        <div className={styles.versionItemTop}>
                          <div className={styles.versionMeta}>
                            <span className={styles.versionReasonBadge}>
                              {getVersionReasonLabel(v.reason)}
                            </span>
                            <span className={styles.versionDate}>{formatDateTimeFull(v.createdAt)}</span>
                            <span className={styles.versionAuthor}>・{v.editedBy.displayName}</span>
                          </div>
                          <div className={styles.versionActions}>
                            <button
                              type="button"
                              className={styles.versionActionBtn}
                              onClick={() => setPreviewVersionId(isPreviewing ? null : v.id)}
                            >
                              <Eye size={13} /> {isPreviewing ? '收合' : '檢視'}
                            </button>
                            {isAuthor && (
                              <button
                                type="button"
                                className={styles.versionRestoreBtn}
                                onClick={() => void handleRestoreVersion(v)}
                                disabled={isRestoring}
                              >
                                <RotateCcw size={13} /> {isRestoring ? '還原中…' : '還原此版本'}
                              </button>
                            )}
                          </div>
                        </div>
                        <div className={styles.versionTitlePreview}>標題：{v.title || '未命名草稿'}</div>
                        {isPreviewing && (
                          <div className={styles.versionContentPreview}>
                            {v.content.trim() ? (
                              <div
                                className={styles.markdownPreviewContent}
                                dangerouslySetInnerHTML={{ __html: renderMarkdown(v.content) }}
                              />
                            ) : (
                              <span className={styles.markdownPreviewEmpty}>（此版本內容為空）</span>
                            )}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
