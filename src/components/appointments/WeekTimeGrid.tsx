/**
 * WeekTimeGrid — calendar time-grid for Day and Week views.
 *
 * Features:
 * - 30-minute rows, default 08:00 to 20:00, scrollable in a fixed-height pane
 *   so the day/week always fits the viewport. The range EXPANDS automatically
 *   to cover any appointment that starts or ends outside it, so an appointment
 *   can never be invisible because of its time (an early-morning booking used
 *   to render above the top of the grid and looked like it had vanished).
 * - Each appointment renders as a positioned block (top = start offset,
 *   height = duration) inside its day column.
 * - Click an appointment to open the detail dialog (handled by parent).
 * - HTML5 drag-and-drop: drag a block, drop onto a 30-min cell to request a
 *   reschedule; parent surfaces an AlertDialog confirmation before persisting.
 * - Mobile: collapses to a single visible day controlled by `mobileSelectedDay`.
 * - Today indicator: red line at current time when today is in view.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { format, isSameDay } from 'date-fns';
import { Badge } from '@/components/ui/badge';
import { cn } from '@/lib/utils';
import SlaChip from './SlaChip';
import ChangeRequestBadge from './ChangeRequestBadge';
import type { AppointmentLike } from './AppointmentDetailDialog';

const DEFAULT_START_HOUR = 8;
const DEFAULT_END_HOUR = 20;
const SLOT_MIN = 30;
const ROW_PX = 28; // height of one 30-min row

const STATUS_TONE: Record<string, string> = {
  pending_confirmation: 'bg-warning/10 border-warning/30 text-warning',
  scheduled: 'bg-info/10 border-info/30 text-info',
  confirmed: 'bg-success/10 border-success/30 text-success',
  checked_in: 'bg-success/10 border-success/30 text-success',
  in_progress: 'bg-warning/10 border-warning/30 text-warning',
  completed: 'bg-primary/10 border-primary/40 text-primary',
  cancelled: 'bg-destructive/10 border-destructive/30 text-destructive line-through opacity-70',
  rejected: 'bg-destructive/10 border-destructive/30 text-destructive line-through opacity-70',
  no_show: 'bg-muted border-border text-muted-foreground line-through',
};

const timeToMin = (t: string) => {
  const [h, m] = (t || '00:00').split(':').map(Number);
  return (h || 0) * 60 + (m || 0);
};
const fmtHour = (h: number) => `${String(h).padStart(2, '0')}:00`;
const minToHHMM = (mins: number) =>
  `${String(Math.floor(mins / 60)).padStart(2, '0')}:${String(mins % 60).padStart(2, '0')}`;

interface Props {
  days: Date[];
  appointments: AppointmentLike[];
  getPatientName: (id: string) => string;
  canEdit: boolean;
  onApptClick: (appt: AppointmentLike) => void;
  onDropReschedule: (apptId: string, newDate: string, newTime: string) => void;
  /** Double-click on an empty time cell — prefill new-appointment dialog. */
  onCellDoubleClick?: (dateIso: string, hhmm: string) => void;
  /** When set (mobile), only render this day column instead of all 7. */
  mobileSelectedDay?: Date | null;
}

export default function WeekTimeGrid({
  days, appointments, getPatientName, canEdit, onApptClick, onDropReschedule, onCellDoubleClick, mobileSelectedDay,
}: Props) {
  const visibleDays = mobileSelectedDay ? [mobileSelectedDay] : days;
  const [draggingId, setDraggingId] = useState<string | null>(null);
  const [hoverCell, setHoverCell] = useState<string | null>(null);
  const scrollerRef = useRef<HTMLDivElement>(null);

  // Dynamic hour range: default working hours, widened to include every
  // appointment in view so none can render outside the visible window.
  const { START_HOUR, END_HOUR, ROWS, isExtended } = useMemo(() => {
    let start = DEFAULT_START_HOUR;
    let end = DEFAULT_END_HOUR;
    appointments.forEach((a) => {
      const s = timeToMin(a.start_time || '');
      const e = s + (a.duration_minutes || 30);
      start = Math.min(start, Math.floor(s / 60));
      end = Math.max(end, Math.ceil(e / 60));
    });
    start = Math.max(0, start);
    end = Math.min(24, Math.max(end, start + 1));
    return {
      START_HOUR: start,
      END_HOUR: end,
      ROWS: ((end - start) * 60) / SLOT_MIN,
      isExtended: start < DEFAULT_START_HOUR || end > DEFAULT_END_HOUR,
    };
  }, [appointments]);

  // Auto-scroll close to current time (or 09:00) on mount/day change
  useEffect(() => {
    if (!scrollerRef.current) return;
    const now = new Date();
    const hour = now.getHours();
    const target = hour >= START_HOUR && hour <= END_HOUR ? hour - 1 : 9 - 1;
    scrollerRef.current.scrollTop = Math.max(0, (target - START_HOUR) * (60 / SLOT_MIN) * ROW_PX);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visibleDays.map(d => d.toISOString()).join(',')]);

  // Live "now" indicator
  const [now, setNow] = useState(new Date());
  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), 60_000);
    return () => clearInterval(t);
  }, []);
  const nowMins = now.getHours() * 60 + now.getMinutes();
  const nowTop = ((nowMins - START_HOUR * 60) / SLOT_MIN) * ROW_PX;
  const nowVisible = nowMins >= START_HOUR * 60 && nowMins <= END_HOUR * 60;

  const apptsByDay = useMemo(() => {
    const m = new Map<string, AppointmentLike[]>();
    appointments.forEach(a => {
      const key = a.appointment_date;
      if (!m.has(key)) m.set(key, []);
      m.get(key)!.push(a);
    });
    return m;
  }, [appointments]);

  return (
    <div className="border rounded-lg overflow-hidden bg-card">
      {isExtended && (
        <div className="px-3 py-1.5 text-[11px] text-muted-foreground border-b bg-muted/30">
          Showing {fmtHour(START_HOUR)}–{fmtHour(END_HOUR)} — extended beyond working hours so
          appointments outside {fmtHour(DEFAULT_START_HOUR)}–{fmtHour(DEFAULT_END_HOUR)} stay visible.
        </div>
      )}
      {/* Header strip — day names */}
      <div
        className="grid border-b bg-muted/40"
        style={{ gridTemplateColumns: `48px repeat(${visibleDays.length}, minmax(0, 1fr))` }}
      >
        <div className="h-12" />
        {visibleDays.map(d => {
          const today = isSameDay(d, new Date());
          return (
            <div key={d.toISOString()} className={cn(
              'h-12 flex flex-col items-center justify-center text-[11px] font-medium border-l',
              today && 'bg-primary/10 text-primary',
            )}>
              <div className="uppercase tracking-wide opacity-70">{format(d, 'EEE')}</div>
              <div className="text-base font-bold leading-tight">{format(d, 'd')}</div>
            </div>
          );
        })}
      </div>

      {/* Scrollable grid */}
      <div ref={scrollerRef} className="overflow-y-auto" style={{ maxHeight: '70vh' }}>
        <div
          className="grid relative"
          style={{
            gridTemplateColumns: `48px repeat(${visibleDays.length}, minmax(0, 1fr))`,
            gridTemplateRows: `repeat(${ROWS}, ${ROW_PX}px)`,
          }}
        >
          {/* Hour rail */}
          {Array.from({ length: END_HOUR - START_HOUR }, (_, i) => {
            const hour = START_HOUR + i;
            return (
              <div
                key={`hr-${hour}`}
                className="text-[10px] text-muted-foreground text-right pr-1 -translate-y-1.5 border-t border-border/60"
                style={{ gridColumn: 1, gridRow: `${i * 2 + 1} / span 2` }}
              >
                {fmtHour(hour)}
              </div>
            );
          })}

          {/* Day columns (background cells for grid lines + drop targets) */}
          {visibleDays.map((day, dayIdx) => {
            const iso = format(day, 'yyyy-MM-dd');
            return Array.from({ length: ROWS }, (_, rowIdx) => {
              const cellMin = START_HOUR * 60 + rowIdx * SLOT_MIN;
              const time = minToHHMM(cellMin);
              const cellKey = `${iso}-${time}`;
              return (
                <div
                  key={cellKey}
                  className={cn(
                    'border-l border-t border-border/40',
                    rowIdx % 2 === 0 ? 'border-t-border/60' : 'border-t-border/20',
                    hoverCell === cellKey && 'bg-primary/10 ring-1 ring-primary/40',
                    canEdit && onCellDoubleClick && 'cursor-cell',
                  )}
                  style={{ gridColumn: dayIdx + 2, gridRow: rowIdx + 1 }}
                  onDoubleClick={() => {
                    if (canEdit && onCellDoubleClick) onCellDoubleClick(iso, time);
                  }}
                  onDragOver={(e) => {
                    if (!draggingId || !canEdit) return;
                    e.preventDefault();
                    e.dataTransfer.dropEffect = 'move';
                    if (hoverCell !== cellKey) setHoverCell(cellKey);
                  }}
                  onDragLeave={() => { if (hoverCell === cellKey) setHoverCell(null); }}
                  onDrop={(e) => {
                    e.preventDefault();
                    const id = e.dataTransfer.getData('text/plain') || draggingId;
                    setHoverCell(null);
                    setDraggingId(null);
                    if (id) onDropReschedule(id, iso, time);
                  }}
                />
              );
            });
          })}

          {/* Now indicator */}
          {nowVisible && visibleDays.some(d => isSameDay(d, new Date())) && (
            <div
              className="pointer-events-none absolute left-12 right-0 border-t-2 border-destructive/30 z-20"
              style={{ top: nowTop }}
            >
              <div className="absolute -left-1 -top-1.5 w-2.5 h-2.5 rounded-full bg-destructive" />
            </div>
          )}

          {/* Appointment blocks (absolutely positioned over their day column) */}
          {visibleDays.map((day, dayIdx) => {
            const iso = format(day, 'yyyy-MM-dd');
            const list = apptsByDay.get(iso) || [];
            return list.map(appt => {
              const startMin = timeToMin(appt.start_time);
              const top = ((startMin - START_HOUR * 60) / SLOT_MIN) * ROW_PX;
              if (top < -ROW_PX || top > ROWS * ROW_PX) return null;
              const height = Math.max(ROW_PX - 2, ((appt.duration_minutes || 30) / SLOT_MIN) * ROW_PX - 2);
              return (
                <button
                  key={appt.id}
                  type="button"
                  draggable={canEdit}
                  onDragStart={(e) => {
                    if (!canEdit) return;
                    setDraggingId(appt.id);
                    e.dataTransfer.setData('text/plain', appt.id);
                    e.dataTransfer.effectAllowed = 'move';
                  }}
                  onDragEnd={() => { setDraggingId(null); setHoverCell(null); }}
                  onClick={() => onApptClick(appt)}
                  className={cn(
                    'absolute z-10 text-left rounded-md border-l-4 px-1.5 py-1 text-[10px] overflow-hidden shadow-xs hover:shadow-md hover:z-20 transition-all',
                    STATUS_TONE[appt.status] || 'bg-card border-border',
                    canEdit ? 'cursor-grab active:cursor-grabbing' : 'cursor-pointer',
                    draggingId === appt.id && 'opacity-50',
                  )}
                  style={{
                    top,
                    height,
                    left: `calc(48px + ((100% - 48px) / ${visibleDays.length}) * ${dayIdx} + 2px)`,
                    width: `calc((100% - 48px) / ${visibleDays.length} - 4px)`,
                  }}
                  title={`${getPatientName(appt.patient_id)} — ${appt.type}`}
                >
                  <div className="flex items-center justify-between gap-1">
                    <span className="font-mono font-semibold">{appt.start_time?.slice(0, 5)}</span>
                    <div className="flex items-center gap-0.5">
                      <ChangeRequestBadge appointmentId={appt.id} />
                      <SlaChip appointmentDate={appt.appointment_date} startTime={appt.start_time} status={appt.status} />
                    </div>
                  </div>
                  <div className="font-medium truncate leading-tight">{getPatientName(appt.patient_id)}</div>
                  {height > 40 && (
                    <div className="flex items-center gap-1 mt-0.5">
                      <Badge variant="outline" className="h-3.5 px-1 text-[8px] capitalize bg-background/60">{appt.type}</Badge>
                      {appt.room && <span className="text-[8px] opacity-70">R{appt.room}</span>}
                    </div>
                  )}
                </button>
              );
            });
          })}
        </div>
      </div>
    </div>
  );
}