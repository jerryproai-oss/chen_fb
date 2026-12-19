'use client';

import { useState, useEffect, useCallback } from 'react';
import Link from 'next/link';
import { X, ArrowLeft, Pencil, Plus, Trash2 } from 'lucide-react';
import type { VehicleInfo } from '@/lib/car/types';
import styles from './page.module.css';
import HelpGuide from '@/components/ui/HelpGuide';
import { carVehicleHelp } from '@/lib/constants/help-content';

function daysUntil(dateStr: string | null): number | null {
  if (!dateStr) return null;
  const target = new Date(dateStr);
  const now = new Date();
  now.setHours(0, 0, 0, 0);
  return Math.ceil((target.getTime() - now.getTime()) / 86400000);
}

function countdownLabel(days: number | null, label: string): { text: string; urgent: boolean } {
  if (days === null) return { text: `${label}：未設定`, urgent: false };
  if (days < 0) return { text: `${label}：已過期 ${Math.abs(days)} 天`, urgent: true };
  if (days === 0) return { text: `${label}：今天到期`, urgent: true };
  if (days <= 30) return { text: `${label}：剩 ${days} 天`, urgent: true };
  return { text: `${label}：剩 ${days} 天`, urgent: false };
}

interface EditForm {
  name: string;
  brand: string;
  model: string;
  plateNumber: string;
  purchaseDate: string;
  warrantyEnd: string;
  insuranceEnd: string;
  nextMaintenanceDate: string;
  nextMaintenanceMileage: string;
  currentMileage: string;
  color: string;
  vin: string;
  note: string;
}

export default function VehiclePage() {
  const [vehicles, setVehicles] = useState<VehicleInfo[]>([]);
  const [selectedVehicleId, setSelectedVehicleId] = useState<string | null>(null);
  const [isAdmin, setIsAdmin] = useState(false);
  const [loading, setLoading] = useState(true);
  const [showEdit, setShowEdit] = useState(false);
  const [showCreate, setShowCreate] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [form, setForm] = useState<EditForm>({
    name: '', brand: '', model: '', plateNumber: '',
    purchaseDate: '', warrantyEnd: '', insuranceEnd: '',
    nextMaintenanceDate: '', nextMaintenanceMileage: '', currentMileage: '',
    color: '', vin: '', note: '',
  });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const fetchVehicle = useCallback(async () => {
    try {
      const [vRes, uRes] = await Promise.all([
        fetch('/api/car/vehicles'),
        fetch('/api/me'),
      ]);
      if (vRes.ok) {
        const vData = await vRes.json();
        const list: VehicleInfo[] = vData.vehicles || [];
        setVehicles(list);
        setSelectedVehicleId((prev) => {
          if (prev && list.some((v) => v.id === prev)) return prev;
          const active = list.find((v) => v.isActive) || list[0] || null;
          return active ? active.id : null;
        });
      }
      if (uRes.ok) {
        const uData = await uRes.json();
        const role = (uData.user || uData)?.role;
        setIsAdmin(role === 'ADMIN' || role === 'TERMINAL' || uData?.actorMode === 'terminal');
      }
    } catch { /* ignore */ }
  }, []);

  const vehicle = vehicles.find((v) => v.id === selectedVehicleId) || vehicles[0] || null;

  useEffect(() => {
    setLoading(true);
    fetchVehicle().finally(() => setLoading(false));
  }, [fetchVehicle]);

  const openCreate = () => {
    setForm({
      name: '', brand: '', model: '', plateNumber: '',
      purchaseDate: '', warrantyEnd: '', insuranceEnd: '',
      nextMaintenanceDate: '', nextMaintenanceMileage: '', currentMileage: '',
      color: '', vin: '', note: '',
    });
    setError('');
    setShowCreate(true);
  };

  const handleCreate = async () => {
    if (!form.name.trim() || !form.brand.trim() || !form.model.trim() || !form.plateNumber.trim()) {
      setError('名稱、品牌、車型、車牌為必填');
      return;
    }
    setSaving(true);
    setError('');
    try {
      const body: Record<string, unknown> = {
        name: form.name.trim(),
        brand: form.brand.trim(),
        model: form.model.trim(),
        plateNumber: form.plateNumber.trim(),
      };
      if (form.purchaseDate) body.purchaseDate = form.purchaseDate;
      if (form.warrantyEnd) body.warrantyEnd = form.warrantyEnd;
      if (form.insuranceEnd) body.insuranceEnd = form.insuranceEnd;
      if (form.nextMaintenanceDate) body.nextMaintenanceDate = form.nextMaintenanceDate;
      if (form.nextMaintenanceMileage) body.nextMaintenanceMileage = parseInt(form.nextMaintenanceMileage);
      if (form.currentMileage) body.currentMileage = parseInt(form.currentMileage);
      if (form.color) body.color = form.color.trim();
      if (form.vin) body.vin = form.vin.trim();
      body.note = form.note.trim() || null;

      const res = await fetch('/api/car/vehicles', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      if (!res.ok) {
        const data = await res.json();
        setError(data.error || '新增失敗');
        return;
      }
      const createdData = await res.json().catch(() => null);
      if (createdData?.vehicle?.id) {
        setSelectedVehicleId(createdData.vehicle.id);
      }
      setShowCreate(false);
      fetchVehicle();
    } catch {
      setError('網路錯誤');
    } finally {
      setSaving(false);
    }
  };

  const openEdit = () => {
    if (!vehicle) return;
    setForm({
      name: vehicle.name,
      brand: vehicle.brand,
      model: vehicle.model,
      plateNumber: vehicle.plateNumber,
      purchaseDate: vehicle.purchaseDate || '',
      warrantyEnd: vehicle.warrantyEnd || '',
      insuranceEnd: vehicle.insuranceEnd || '',
      nextMaintenanceDate: vehicle.nextMaintenanceDate || '',
      nextMaintenanceMileage: vehicle.nextMaintenanceMileage?.toString() || '',
      currentMileage: vehicle.currentMileage?.toString() || '',
      color: vehicle.color || '',
      vin: vehicle.vin || '',
      note: vehicle.note || '',
    });
    setError('');
    setShowEdit(true);
  };

  const handleSave = async () => {
    if (!vehicle) return;
    if (!form.name.trim() || !form.brand.trim() || !form.model.trim() || !form.plateNumber.trim()) {
      setError('名稱、品牌、車型、車牌為必填');
      return;
    }
    setSaving(true);
    setError('');
    try {
      const body: Record<string, unknown> = {
        name: form.name.trim(),
        brand: form.brand.trim(),
        model: form.model.trim(),
        plateNumber: form.plateNumber.trim(),
        purchaseDate: form.purchaseDate || null,
        warrantyEnd: form.warrantyEnd || null,
        insuranceEnd: form.insuranceEnd || null,
        nextMaintenanceDate: form.nextMaintenanceDate || null,
        nextMaintenanceMileage: form.nextMaintenanceMileage ? parseInt(form.nextMaintenanceMileage, 10) : null,
        currentMileage: form.currentMileage ? parseInt(form.currentMileage, 10) : null,
        color: form.color.trim() || null,
        vin: form.vin.trim() || null,
        note: form.note.trim() || null,
      };

      const res = await fetch(`/api/car/vehicles/${vehicle.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      if (!res.ok) {
        const data = await res.json();
        setError(data.error || '更新失敗');
        return;
      }
      setShowEdit(false);
      fetchVehicle();
    } catch {
      setError('網路錯誤');
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteVehicle = async () => {
    if (!vehicle || !isAdmin) return;
    if (
      !confirm(
        `確定要刪除（停用）車輛「${vehicle.name} (${vehicle.plateNumber})」嗎？\n停用後將不再顯示於車輛列表，既有的歷史預約、加油與保養紀錄仍會保留。`,
      )
    ) {
      return;
    }
    setDeleting(true);
    setError('');
    try {
      const res = await fetch(`/api/car/vehicles/${vehicle.id}`, {
        method: 'DELETE',
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        setError(data.error || '刪除車輛失敗');
        return;
      }
      setShowEdit(false);
      setSelectedVehicleId(null);
      await fetchVehicle();
    } catch {
      setError('網路錯誤');
    } finally {
      setDeleting(false);
    }
  };

  if (loading) {
    return <div className={styles.container}><div className={styles.loading}>載入中...</div></div>;
  }

  if (!vehicle) {
    return (
      <div className={styles.container}>
        <div className={styles.header}>
          <Link href="/calendar" className={styles.backLink}><ArrowLeft size={16} /> 行事曆</Link>
          <h1 className={styles.pageTitle}>🚙 車輛資訊 <HelpGuide content={carVehicleHelp} /></h1>
        </div>
        <div className={styles.emptyState}>
          <div className={styles.emptyIcon}>🚙</div>
          <div className={styles.emptyText}>尚未設定車輛資訊</div>
          {isAdmin && (
            <button type="button" className={styles.btnSave} onClick={openCreate} style={{ marginTop: '1rem' }}>
              <Plus size={16} /> 新增車輛
            </button>
          )}
        </div>

        {/* 新增車輛 Dialog */}
        {showCreate && (
          <div className={styles.modalOverlay} onClick={() => setShowCreate(false)}>
            <div className={styles.modal} onClick={e => e.stopPropagation()}>
              <div className={styles.modalHeader}>
                <h2 className={styles.modalTitle}>新增車輛</h2>
                <button type="button" className={styles.modalClose} onClick={() => setShowCreate(false)}>
                  <X size={20} />
                </button>
              </div>
              <div className={styles.modalBody}>
                {error && <div className={styles.errorMsg}>{error}</div>}
                <div className={styles.formRow}>
                  <div className={styles.formGroup}>
                    <label className={styles.formLabel}>名稱 *</label>
                    <input type="text" className={styles.formInput} value={form.name}
                      placeholder="如：CX-30"
                      onChange={e => setForm({ ...form, name: e.target.value })} />
                  </div>
                  <div className={styles.formGroup}>
                    <label className={styles.formLabel}>品牌 *</label>
                    <input type="text" className={styles.formInput} value={form.brand}
                      placeholder="如：Mazda"
                      onChange={e => setForm({ ...form, brand: e.target.value })} />
                  </div>
                </div>
                <div className={styles.formRow}>
                  <div className={styles.formGroup}>
                    <label className={styles.formLabel}>車型 *</label>
                    <input type="text" className={styles.formInput} value={form.model}
                      placeholder="如：CX-30 旗艦進化型"
                      onChange={e => setForm({ ...form, model: e.target.value })} />
                  </div>
                  <div className={styles.formGroup}>
                    <label className={styles.formLabel}>車牌號碼 *</label>
                    <input type="text" className={styles.formInput} value={form.plateNumber}
                      placeholder="如：ABC-1234"
                      onChange={e => setForm({ ...form, plateNumber: e.target.value })} />
                  </div>
                </div>
                <div className={styles.formRow}>
                  <div className={styles.formGroup}>
                    <label className={styles.formLabel}>車色</label>
                    <input type="text" className={styles.formInput} value={form.color}
                      onChange={e => setForm({ ...form, color: e.target.value })} />
                  </div>
                  <div className={styles.formGroup}>
                    <label className={styles.formLabel}>目前里程 (km)</label>
                    <input type="number" className={styles.formInput} value={form.currentMileage}
                      onChange={e => setForm({ ...form, currentMileage: e.target.value })} />
                  </div>
                </div>
                <div className={styles.formRow}>
                  <div className={styles.formGroup}>
                    <label className={styles.formLabel}>購入日期</label>
                    <input type="date" className={styles.formInput} value={form.purchaseDate}
                      onChange={e => setForm({ ...form, purchaseDate: e.target.value })} />
                  </div>
                  <div className={styles.formGroup}>
                    <label className={styles.formLabel}>保固到期日</label>
                    <input type="date" className={styles.formInput} value={form.warrantyEnd}
                      onChange={e => setForm({ ...form, warrantyEnd: e.target.value })} />
                  </div>
                </div>
              </div>
              <div className={styles.modalFooter}>
                <button type="button" className={styles.btnCancel} onClick={() => setShowCreate(false)}>取消</button>
                <button type="button" className={styles.btnSave} onClick={handleCreate} disabled={saving}>
                  {saving ? '新增中...' : '新增車輛'}
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    );
  }

  const warrantyDays = daysUntil(vehicle.warrantyEnd);
  const insuranceDays = daysUntil(vehicle.insuranceEnd);
  const maintDays = daysUntil(vehicle.nextMaintenanceDate);
  const warranty = countdownLabel(warrantyDays, '保固');
  const insurance = countdownLabel(insuranceDays, '保險');
  const maintenance = countdownLabel(maintDays, '保養');

  return (
    <div className={styles.container}>
      {/* Header */}
      <div className={styles.header}>
        <Link href="/calendar" className={styles.backLink}><ArrowLeft size={16} /> 行事曆</Link>
        <div className={styles.headerRow}>
          <h1 className={styles.pageTitle}>🚙 車輛資訊 <HelpGuide content={carVehicleHelp} /></h1>
          {isAdmin && (
            <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
              <button type="button" className={styles.editBtn} onClick={openCreate}>
                <Plus size={14} /> 新增車輛
              </button>
              <button type="button" className={styles.editBtn} onClick={openEdit}>
                <Pencil size={14} /> 編輯
              </button>
              <button
                type="button"
                className={styles.deleteBtnHeader}
                onClick={handleDeleteVehicle}
                disabled={deleting}
              >
                <Trash2 size={14} /> {deleting ? '刪除中...' : '刪除'}
              </button>
            </div>
          )}
        </div>
        {vehicles.length > 1 && (
          <div className={styles.vehicleTabs} role="tablist" aria-label="切換車輛">
            {vehicles.map((v) => (
              <button
                key={v.id}
                type="button"
                role="tab"
                aria-selected={v.id === vehicle.id}
                className={`${styles.vehicleTab} ${v.id === vehicle.id ? styles.vehicleTabActive : ''}`}
                onClick={() => setSelectedVehicleId(v.id)}
              >
                {v.name}（{v.plateNumber}）
              </button>
            ))}
          </div>
        )}
      </div>

      {error && !showEdit && !showCreate && (
        <div className={styles.errorMsg}>{error}</div>
      )}

      {/* Vehicle Card */}
      <div className={styles.vehicleCard}>
        <div className={styles.vehicleHeader}>
          <h2 className={styles.vehicleName}>{vehicle.name}</h2>
          <span className={styles.vehiclePlate}>{vehicle.plateNumber}</span>
        </div>
        <div className={styles.infoGrid}>
          <div className={styles.infoItem}>
            <span className={styles.infoLabel}>品牌</span>
            <span className={styles.infoValue}>{vehicle.brand}</span>
          </div>
          <div className={styles.infoItem}>
            <span className={styles.infoLabel}>車型</span>
            <span className={styles.infoValue}>{vehicle.model}</span>
          </div>
          {vehicle.color && (
            <div className={styles.infoItem}>
              <span className={styles.infoLabel}>車色</span>
              <span className={styles.infoValue}>{vehicle.color}</span>
            </div>
          )}
          {vehicle.purchaseDate && (
            <div className={styles.infoItem}>
              <span className={styles.infoLabel}>購入日期</span>
              <span className={styles.infoValue}>
                {new Date(vehicle.purchaseDate).toLocaleDateString('zh-TW')}
              </span>
            </div>
          )}
          {vehicle.vin && (
            <div className={styles.infoItem}>
              <span className={styles.infoLabel}>車身號碼</span>
              <span className={styles.infoValue}>{vehicle.vin}</span>
            </div>
          )}
        </div>
      </div>

      {/* Mileage */}
      <div className={styles.mileageCard}>
        <div className={styles.mileageLabel}>目前里程</div>
        <div className={styles.mileageValue}>
          {vehicle.currentMileage != null ? vehicle.currentMileage.toLocaleString() : '—'}
          <span className={styles.mileageUnit}> km</span>
        </div>
      </div>

      {/* Status Tags */}
      <div className={styles.statusGrid}>
        <Link href="/car/warranty" className={`${styles.statusCard} ${warranty.urgent ? styles.statusUrgent : ''}`} style={{ textDecoration: 'none', color: 'inherit' }}>
          <span className={styles.statusIcon}>🛡️</span>
          <span className={styles.statusText}>{warranty.text}</span>
        </Link>
        <Link href="/car/insurance" className={`${styles.statusCard} ${insurance.urgent ? styles.statusUrgent : ''}`} style={{ textDecoration: 'none', color: 'inherit' }}>
          <span className={styles.statusIcon}>📋</span>
          <span className={styles.statusText}>{insurance.text}</span>
        </Link>
        <Link href="/car/maintenance" className={`${styles.statusCard} ${maintenance.urgent ? styles.statusUrgent : ''}`} style={{ textDecoration: 'none', color: 'inherit' }}>
          <span className={styles.statusIcon}>🔧</span>
          <span className={styles.statusText}>{maintenance.text}</span>
          {vehicle.nextMaintenanceMileage && (
            <span className={styles.statusSub}>
              或 {vehicle.nextMaintenanceMileage.toLocaleString()} km
            </span>
          )}
        </Link>
      </div>

      {vehicle.note && (
        <div className={styles.noteCard}>
          <strong>備註：</strong>{vehicle.note}
        </div>
      )}

      {/* Edit Dialog */}
      {showEdit && (
        <div className={styles.modalOverlay} onClick={() => setShowEdit(false)}>
          <div className={styles.modal} onClick={e => e.stopPropagation()}>
            <div className={styles.modalHeader}>
              <h2 className={styles.modalTitle}>編輯車輛資訊</h2>
              <button type="button" className={styles.modalClose} onClick={() => setShowEdit(false)}>
                <X size={20} />
              </button>
            </div>
            <div className={styles.modalBody}>
              {error && <div className={styles.errorMsg}>{error}</div>}
              <div className={styles.formRow}>
                <div className={styles.formGroup}>
                  <label className={styles.formLabel}>名稱</label>
                  <input type="text" className={styles.formInput} value={form.name}
                    onChange={e => setForm({ ...form, name: e.target.value })} />
                </div>
                <div className={styles.formGroup}>
                  <label className={styles.formLabel}>品牌</label>
                  <input type="text" className={styles.formInput} value={form.brand}
                    onChange={e => setForm({ ...form, brand: e.target.value })} />
                </div>
              </div>
              <div className={styles.formRow}>
                <div className={styles.formGroup}>
                  <label className={styles.formLabel}>車型</label>
                  <input type="text" className={styles.formInput} value={form.model}
                    onChange={e => setForm({ ...form, model: e.target.value })} />
                </div>
                <div className={styles.formGroup}>
                  <label className={styles.formLabel}>車牌號碼</label>
                  <input type="text" className={styles.formInput} value={form.plateNumber}
                    onChange={e => setForm({ ...form, plateNumber: e.target.value })} />
                </div>
              </div>
              <div className={styles.formRow}>
                <div className={styles.formGroup}>
                  <label className={styles.formLabel}>車色</label>
                  <input type="text" className={styles.formInput} value={form.color}
                    onChange={e => setForm({ ...form, color: e.target.value })} />
                </div>
                <div className={styles.formGroup}>
                  <label className={styles.formLabel}>目前里程 (km)</label>
                  <input type="number" className={styles.formInput} value={form.currentMileage}
                    onChange={e => setForm({ ...form, currentMileage: e.target.value })} />
                </div>
              </div>
              <div className={styles.formRow}>
                <div className={styles.formGroup}>
                  <label className={styles.formLabel}>購入日期</label>
                  <input type="date" className={styles.formInput} value={form.purchaseDate}
                    onChange={e => setForm({ ...form, purchaseDate: e.target.value })} />
                </div>
                <div className={styles.formGroup}>
                  <label className={styles.formLabel}>保固到期日</label>
                  <input type="date" className={styles.formInput} value={form.warrantyEnd}
                    onChange={e => setForm({ ...form, warrantyEnd: e.target.value })} />
                </div>
              </div>
              <div className={styles.formRow}>
                <div className={styles.formGroup}>
                  <label className={styles.formLabel}>保險到期日</label>
                  <input type="date" className={styles.formInput} value={form.insuranceEnd}
                    onChange={e => setForm({ ...form, insuranceEnd: e.target.value })} />
                </div>
                <div className={styles.formGroup}>
                  <label className={styles.formLabel}>下次保養日期</label>
                  <input type="date" className={styles.formInput} value={form.nextMaintenanceDate}
                    onChange={e => setForm({ ...form, nextMaintenanceDate: e.target.value })} />
                </div>
              </div>
              <div className={styles.formRow}>
                <div className={styles.formGroup}>
                  <label className={styles.formLabel}>下次保養里程</label>
                  <input type="number" className={styles.formInput} value={form.nextMaintenanceMileage}
                    onChange={e => setForm({ ...form, nextMaintenanceMileage: e.target.value })} />
                </div>
                <div className={styles.formGroup}>
                  <label className={styles.formLabel}>車身號碼</label>
                  <input type="text" className={styles.formInput} value={form.vin}
                    onChange={e => setForm({ ...form, vin: e.target.value })} />
                </div>
              </div>
              <div className={styles.formGroup}>
                <label className={styles.formLabel}>備註</label>
                <textarea className={styles.formTextarea} value={form.note}
                  onChange={e => setForm({ ...form, note: e.target.value })} />
              </div>
            </div>
            <div className={`${styles.modalFooter} ${styles.modalFooterSplit}`}>
              {isAdmin ? (
                <button
                  type="button"
                  className={styles.btnDanger}
                  onClick={handleDeleteVehicle}
                  disabled={saving || deleting}
                >
                  <Trash2 size={14} /> {deleting ? '刪除中...' : '刪除車輛'}
                </button>
              ) : (
                <div />
              )}
              <div style={{ display: 'flex', gap: '8px' }}>
                <button type="button" className={styles.btnCancel} onClick={() => setShowEdit(false)}>取消</button>
                <button type="button" className={styles.btnSave} onClick={handleSave} disabled={saving || deleting}>
                  {saving ? '儲存中...' : '儲存'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Create Dialog (共用，vehicle 存在或不存在都可用) */}
      {showCreate && (
        <div className={styles.modalOverlay} onClick={() => setShowCreate(false)}>
          <div className={styles.modal} onClick={e => e.stopPropagation()}>
            <div className={styles.modalHeader}>
              <h2 className={styles.modalTitle}>新增車輛</h2>
              <button type="button" className={styles.modalClose} onClick={() => setShowCreate(false)}>
                <X size={20} />
              </button>
            </div>
            <div className={styles.modalBody}>
              {error && <div className={styles.errorMsg}>{error}</div>}
              <div className={styles.formRow}>
                <div className={styles.formGroup}>
                  <label className={styles.formLabel}>名稱 *</label>
                  <input type="text" className={styles.formInput} value={form.name}
                    placeholder="如：CX-30"
                    onChange={e => setForm({ ...form, name: e.target.value })} />
                </div>
                <div className={styles.formGroup}>
                  <label className={styles.formLabel}>品牌 *</label>
                  <input type="text" className={styles.formInput} value={form.brand}
                    placeholder="如：Mazda"
                    onChange={e => setForm({ ...form, brand: e.target.value })} />
                </div>
              </div>
              <div className={styles.formRow}>
                <div className={styles.formGroup}>
                  <label className={styles.formLabel}>車型 *</label>
                  <input type="text" className={styles.formInput} value={form.model}
                    placeholder="如：CX-30 旗艦進化型"
                    onChange={e => setForm({ ...form, model: e.target.value })} />
                </div>
                <div className={styles.formGroup}>
                  <label className={styles.formLabel}>車牌號碼 *</label>
                  <input type="text" className={styles.formInput} value={form.plateNumber}
                    placeholder="如：ABC-1234"
                    onChange={e => setForm({ ...form, plateNumber: e.target.value })} />
                </div>
              </div>
              <div className={styles.formRow}>
                <div className={styles.formGroup}>
                  <label className={styles.formLabel}>車色</label>
                  <input type="text" className={styles.formInput} value={form.color}
                    onChange={e => setForm({ ...form, color: e.target.value })} />
                </div>
                <div className={styles.formGroup}>
                  <label className={styles.formLabel}>目前里程 (km)</label>
                  <input type="number" className={styles.formInput} value={form.currentMileage}
                    onChange={e => setForm({ ...form, currentMileage: e.target.value })} />
                </div>
              </div>
              <div className={styles.formRow}>
                <div className={styles.formGroup}>
                  <label className={styles.formLabel}>購入日期</label>
                  <input type="date" className={styles.formInput} value={form.purchaseDate}
                    onChange={e => setForm({ ...form, purchaseDate: e.target.value })} />
                </div>
                <div className={styles.formGroup}>
                  <label className={styles.formLabel}>保固到期日</label>
                  <input type="date" className={styles.formInput} value={form.warrantyEnd}
                    onChange={e => setForm({ ...form, warrantyEnd: e.target.value })} />
                </div>
              </div>
            </div>
            <div className={styles.modalFooter}>
              <button type="button" className={styles.btnCancel} onClick={() => setShowCreate(false)}>取消</button>
              <button type="button" className={styles.btnSave} onClick={handleCreate} disabled={saving}>
                {saving ? '新增中...' : '新增車輛'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
