import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  Archive,
  ArchiveRestore,
  Ban,
  Banknote,
  Edit3,
  MessageCircle,
  MoreVertical,
  Printer,
  RotateCcw,
  Snowflake,
  Trash2,
} from 'lucide-react';
import type { Member } from '@/types/database';

interface MemberActionsMenuProps {
  member: Member;
  isOwner: boolean;
  whatsappUrl: string | null;
  busy?: boolean;
  onInvalidPhone?: () => void;
  onEdit: () => void;
  onCollectFee: () => void;
  onPrintReceipt: () => void;
  onFreezeToggle: () => void;
  onSuspendOrReactivate: () => void;
  onArchiveOrRestore: () => void;
  onDeletePermanently: () => void;
}

const MENU_WIDTH = 236;
const VIEWPORT_MARGIN = 10;
const TRIGGER_GAP = 6;

export const MemberActionsMenu: React.FC<MemberActionsMenuProps> = ({
  member,
  isOwner,
  whatsappUrl,
  busy = false,
  onInvalidPhone,
  onEdit,
  onCollectFee,
  onPrintReceipt,
  onFreezeToggle,
  onSuspendOrReactivate,
  onArchiveOrRestore,
  onDeletePermanently,
}) => {
  const [open, setOpen] = useState(false);
  const [coords, setCoords] = useState<{
    top: number;
    left: number;
    maxHeight: number;
    flippedUp: boolean;
    ready: boolean;
  }>({ top: 0, left: 0, maxHeight: 360, flippedUp: false, ready: false });

  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);

  const isSuspended = member.status === 'suspended';
  const isArchived = member.status === 'archived';
  const isFrozen = member.status === 'frozen';
  const hasPhone = Boolean(member.phone && member.phone.trim());
  const freezeDisabled = isSuspended || isArchived;

  const updatePosition = useCallback(() => {
    const trigger = triggerRef.current;
    const menu = menuRef.current;
    if (!trigger || !menu) return;

    const rect = trigger.getBoundingClientRect();
    const menuRect = menu.getBoundingClientRect();
    const menuHeight = menu.scrollHeight || menuRect.height || 340;
    const menuWidth = menuRect.width || MENU_WIDTH;

    // Never allow the dropdown to overlap the sticky top navigation bar
    const headerEl = document.querySelector('header');
    const headerBottom = headerEl ? headerEl.getBoundingClientRect().bottom : 64;
    const safeTop = Math.max(VIEWPORT_MARGIN, Math.ceil(headerBottom) + 8);

    const spaceBelow = Math.max(0, window.innerHeight - rect.bottom - TRIGGER_GAP - VIEWPORT_MARGIN);
    const spaceAbove = Math.max(0, rect.top - TRIGGER_GAP - safeTop);

    // Open downward by default on top rows; only flip upward when bottom space is tight
    // AND there is clearly more room above (below the navbar) than below.
    const shouldFlipUp = spaceBelow < Math.min(menuHeight, 260) && spaceAbove > spaceBelow;

    let top: number;
    let maxHeight: number;
    if (shouldFlipUp) {
      maxHeight = Math.max(160, spaceAbove);
      const renderedHeight = Math.min(menuHeight, maxHeight);
      top = Math.max(safeTop, rect.top - renderedHeight - TRIGGER_GAP);
    } else {
      top = Math.max(safeTop, rect.bottom + TRIGGER_GAP);
      maxHeight = Math.max(160, window.innerHeight - top - VIEWPORT_MARGIN);
    }

    const rawLeft = rect.right - menuWidth;
    const left = Math.max(
      VIEWPORT_MARGIN,
      Math.min(rawLeft, window.innerWidth - menuWidth - VIEWPORT_MARGIN)
    );

    setCoords({ top, left, maxHeight, flippedUp: shouldFlipUp, ready: true });
  }, []);

  useLayoutEffect(() => {
    if (!open) {
      setCoords((prev) => ({ ...prev, ready: false }));
      return;
    }
    updatePosition();
  }, [open, updatePosition]);

  useEffect(() => {
    if (!open) return;

    const handlePointerDown = (e: PointerEvent) => {
      const target = e.target as Node | null;
      if (!target) return;
      if (triggerRef.current?.contains(target) || menuRef.current?.contains(target)) {
        return;
      }
      setOpen(false);
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        setOpen(false);
        triggerRef.current?.focus();
      }
    };

    const handleScrollOrResize = () => {
      setOpen(false);
    };

    document.addEventListener('pointerdown', handlePointerDown, true);
    document.addEventListener('keydown', handleKeyDown, true);
    window.addEventListener('scroll', handleScrollOrResize, true);
    window.addEventListener('resize', handleScrollOrResize);

    return () => {
      document.removeEventListener('pointerdown', handlePointerDown, true);
      document.removeEventListener('keydown', handleKeyDown, true);
      window.removeEventListener('scroll', handleScrollOrResize, true);
      window.removeEventListener('resize', handleScrollOrResize);
    };
  }, [open]);

  const runAction = (fn: () => void) => {
    setOpen(false);
    fn();
  };

  const itemBase =
    'flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-xs font-medium text-zinc-200 transition hover:bg-white/[0.07] hover:text-white focus:bg-white/[0.08] focus:outline-none disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:bg-transparent disabled:hover:text-zinc-200';

  return (
    <div className="inline-flex justify-end">
      <button
        ref={triggerRef}
        type="button"
        disabled={busy}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={`Actions for ${member.full_name}`}
        title="Member actions"
        onClick={() => setOpen((prev) => !prev)}
        className={`inline-flex h-8 w-8 items-center justify-center rounded-xl border transition focus:outline-none disabled:opacity-40 ${
          open
            ? 'border-amber-500/50 bg-[#18181D] text-amber-400 shadow-xs'
            : 'border-zinc-200/80 bg-zinc-50 text-zinc-600 hover:border-zinc-300 hover:bg-zinc-100 hover:text-zinc-900 dark:border-white/[0.08] dark:bg-[#141418] dark:text-[#A1A1AA] dark:hover:border-white/[0.16] dark:hover:bg-[#1C1C22] dark:hover:text-[#F4F4F5]'
        }`}
      >
        <MoreVertical className="h-4 w-4" />
      </button>

      {open &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            ref={menuRef}
            role="menu"
            aria-label={`Actions for ${member.full_name}`}
            style={{
              position: 'fixed',
              top: coords.top,
              left: coords.left,
              width: MENU_WIDTH,
              maxHeight: coords.maxHeight,
              zIndex: 45,
              visibility: coords.ready ? 'visible' : 'hidden',
              transformOrigin: coords.flippedUp ? 'bottom right' : 'top right',
            }}
            className="overflow-y-auto rounded-xl border border-white/[0.11] bg-[#0D0D11] p-1.5 text-[#F4F4F5] shadow-2xl shadow-black/60 ring-1 ring-black/40"
          >
            {/* Member Context Header */}
            <div className="mb-1 border-b border-white/[0.07] px-2.5 py-1.5">
              <div className="truncate text-[11px] font-semibold text-zinc-100">
                {member.full_name}
              </div>
              <div className="tnum font-mono text-[10px] text-zinc-400">
                {member.member_code}
              </div>
            </div>

            {/* Group 1: Core Member Operations */}
            <div className="space-y-0.5">
              <button
                type="button"
                role="menuitem"
                onClick={() => runAction(onEdit)}
                className={itemBase}
              >
                <Edit3 className="h-3.5 w-3.5 shrink-0 text-amber-400" />
                <span>Edit Member</span>
              </button>

              <button
                type="button"
                role="menuitem"
                onClick={() => runAction(onCollectFee)}
                className={itemBase}
              >
                <Banknote className="h-3.5 w-3.5 shrink-0 text-emerald-400" />
                <span>Collect Fee / Renew</span>
              </button>

              {whatsappUrl ? (
                <a
                  href={whatsappUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  role="menuitem"
                  onClick={() => setOpen(false)}
                  className={itemBase}
                >
                  <MessageCircle className="h-3.5 w-3.5 shrink-0 text-emerald-400" />
                  <span>Send WhatsApp Reminder</span>
                </a>
              ) : hasPhone ? (
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setOpen(false);
                    onInvalidPhone?.();
                  }}
                  title="Invalid phone number — edit this member's phone"
                  className={itemBase}
                >
                  <MessageCircle className="h-3.5 w-3.5 shrink-0 text-amber-400" />
                  <span className="truncate">Send WhatsApp Reminder</span>
                </button>
              ) : (
                <button
                  type="button"
                  role="menuitem"
                  disabled
                  title="No phone number on file for this member"
                  className={itemBase}
                >
                  <MessageCircle className="h-3.5 w-3.5 shrink-0 text-zinc-500" />
                  <span className="truncate">Send WhatsApp Reminder</span>
                </button>
              )}

              <button
                type="button"
                role="menuitem"
                onClick={() => runAction(onPrintReceipt)}
                className={itemBase}
              >
                <Printer className="h-3.5 w-3.5 shrink-0 text-sky-400" />
                <span>Print Thermal Receipt</span>
              </button>

              <button
                type="button"
                role="menuitem"
                disabled={freezeDisabled}
                title={
                  freezeDisabled
                    ? 'Restore this member before freezing or unfreezing'
                    : isFrozen
                      ? 'Unfreeze membership and extend validity'
                      : 'Temporarily freeze / hold membership'
                }
                onClick={() => runAction(onFreezeToggle)}
                className={itemBase}
              >
                <Snowflake className="h-3.5 w-3.5 shrink-0 text-sky-400" />
                <span>{isFrozen ? 'Unfreeze Membership' : 'Freeze Membership'}</span>
              </button>
            </div>

            {/* Divider */}
            <div className="my-1.5 border-t border-white/[0.08]" role="separator" />

            {/* Group 2: Lifecycle Actions (Suspend/Reactivate & Archive/Restore) */}
            <div className="space-y-0.5">
              <button
                type="button"
                role="menuitem"
                onClick={() => runAction(onSuspendOrReactivate)}
                className={
                  isSuspended
                    ? 'flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-xs font-medium text-emerald-300 transition hover:bg-emerald-500/15 hover:text-emerald-200 focus:bg-emerald-500/15 focus:outline-none'
                    : 'flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-xs font-medium text-rose-300 transition hover:bg-rose-500/15 hover:text-rose-200 focus:bg-rose-500/15 focus:outline-none'
                }
              >
                {isSuspended ? (
                  <>
                    <RotateCcw className="h-3.5 w-3.5 shrink-0 text-emerald-400" />
                    <span>Reactivate Member</span>
                  </>
                ) : (
                  <>
                    <Ban className="h-3.5 w-3.5 shrink-0 text-rose-400" />
                    <span>Suspend / Ban Member</span>
                  </>
                )}
              </button>

              <button
                type="button"
                role="menuitem"
                onClick={() => runAction(onArchiveOrRestore)}
                className={
                  isArchived
                    ? 'flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-xs font-medium text-emerald-300 transition hover:bg-emerald-500/15 hover:text-emerald-200 focus:bg-emerald-500/15 focus:outline-none'
                    : itemBase
                }
              >
                {isArchived ? (
                  <>
                    <ArchiveRestore className="h-3.5 w-3.5 shrink-0 text-emerald-400" />
                    <span>Restore Member</span>
                  </>
                ) : (
                  <>
                    <Archive className="h-3.5 w-3.5 shrink-0 text-zinc-400" />
                    <span>Archive Member</span>
                  </>
                )}
              </button>
            </div>

            {/* Red Danger Divider & Permanent Delete — OWNER ONLY (completely hidden from staff) */}
            {isOwner && (
              <>
                <div className="my-1.5 border-t border-red-500/30" role="separator" />
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => runAction(onDeletePermanently)}
                  className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-xs font-semibold text-red-400 transition hover:bg-red-500/15 hover:text-red-300 focus:bg-red-500/15 focus:outline-none"
                >
                  <Trash2 className="h-3.5 w-3.5 shrink-0 text-red-500" />
                  <span>Delete Permanently</span>
                </button>
              </>
            )}
          </div>,
          document.body
        )}
    </div>
  );
};
