import { useEffect, useRef, useState, type ReactNode } from 'react';
import { downloadCsv, type CsvValue } from './reports/csv';
import { downloadXlsx, fileSafe, selectionState, selectRange } from './table/export';
import { dropIndex, mergeColumnOrder, mergeHidden, moveItem, nextSort, searchRows, sortRows, toggleHidden, visibleKeys as visibleColumnKeys, type Cell, type Sort } from './table/helpers';
import { Columns3, Download, Eye, FileDown, FileSpreadsheet, FileText, GripVertical } from 'lucide-react';
import { downloadTablePdf } from './table/pdf';
import { Popover } from './Dropdown';
import { todayIso } from './engine/collections';

export interface Column<T> {
  key: string;
  label: string;
  render: (row: T) => ReactNode;
  /** Value to sort by. Columns without one are not sortable. */
  sortValue?: (row: T) => Cell;
  /** Text the search box looks in. Defaults to the sort value. */
  searchText?: (row: T) => Cell;
  /** Value written to CSV / Excel. Defaults to the sort value, then the search text. Return undefined to leave the column out. */
  exportValue?: (row: T) => CsvValue;
  /** Leave this column out of exports. */
  noExport?: boolean;
  className?: string;
  /** Width in pixels or CSS unit (e.g. 90 or '90px'). Allows columns to have perfect proportions. */
  width?: number | string;
}

export interface ExtraFilter<T> {
  controls: ReactNode; // dropdowns etc. shown next to the search box
  active: boolean;
  clear: () => void;
  test: (row: T) => boolean;
}

function load<V>(key: string, fallback: V): V {
  try {
    const raw = localStorage.getItem(key);
    return raw === null ? fallback : (JSON.parse(raw) as V);
  } catch {
    return fallback;
  }
}

function save(key: string, value: unknown) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    /* storage unavailable */
  }
}

/**
 * Table with row hover, search + extra filters ("Showing X of Y"), click-to-sort headings
 * (ascending → descending → off), drag-to-reorder columns, and optional drag-to-reorder rows
 * (by the ⋮⋮ handle, or Alt+Up/Down) while no sort or filter is active.
 * Column order and sort are remembered per table on this computer.
 */
export default function DataTable<T>({
  rows,
  columns,
  rowKey,
  storageKey,
  noun,
  searchPlaceholder = 'Search',
  extraFilter,
  actions,
  rowClassName,
  onReorder,
  emptyText,
  selectable = true,
  bulkActions,
  exportName,
  hideCount = false,
  toolbarActions,
  title,
}: {
  rows: T[];
  columns: Column<T>[];
  rowKey: (row: T) => string | number;
  storageKey: string;
  noun: [string, string]; // e.g. ['contact', 'contacts']
  searchPlaceholder?: string;
  extraFilter?: ExtraFilter<T>;
  actions?: (row: T) => ReactNode;
  rowClassName?: (row: T) => string;
  /** Called with the row keys in their new order. Enables the drag handle column. */
  onReorder?: (keys: (string | number)[]) => void;
  emptyText?: string;
  /** Tick boxes on every row (default on). */
  selectable?: boolean;
  /** Extra buttons shown while rows are ticked. Gets the ticked rows (in table order) and a function to clear the ticks. */
  bulkActions?: (selected: T[], clear: () => void) => ReactNode;
  /** File name for exports (without extension). Defaults to the table name and today's date. */
  exportName?: string;
  /** Hide the row count text in table tools */
  hideCount?: boolean;
  /** Buttons shown at the right end of the search row (e.g. "Add member"). */
  toolbarActions?: ReactNode;
  /** Optional title or heading rendered in the same row before search input */
  title?: ReactNode;
}) {
  const keys = columns.map((c) => c.key);
  const [order, setOrder] = useState(() => mergeColumnOrder(load(`table-columns:${storageKey}`, null), keys));
  const [hidden, setHiddenState] = useState<string[]>(() => mergeHidden(load(`table-hidden:${storageKey}`, null), keys));
  const setHidden = (h: string[]) => {
    setHiddenState(h);
    save(`table-hidden:${storageKey}`, h);
  };
  const [columnsOpen, setColumnsOpen] = useState(false);
  const [dragMenuCol, setDragMenuCol] = useState<string | null>(null);
  const columnsRef = useRef<HTMLDivElement>(null);
  const exportRef = useRef<HTMLDivElement>(null);
  const [sort, setSortState] = useState<Sort>(() => {
    const s = load<Sort>(`table-sort:${storageKey}`, null);
    return s && keys.includes(s.key) ? s : null;
  });
  const [query, setQuery] = useState('');
  const [dragCol, setDragColState] = useState<string | null>(null);
  const dragColRef = useRef<string | null>(null); // read in drag events, which can arrive before a re-render
  const setDragCol = (v: string | null) => {
    dragColRef.current = v;
    setDragColState(v);
  };
  const [overCol, setOverCol] = useState<string | null>(null);
  const [widths, setWidths] = useState<Record<string, number>>(() => load(`table-widths:${storageKey}`, {}));
  const resizingRef = useRef<{ key: string; startX: number; startWidth: number } | null>(null);

  const startResize = (key: string, e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    const th = (e.currentTarget as HTMLElement).closest('th') as HTMLElement;
    const startWidth = th.getBoundingClientRect().width;
    const startX = e.clientX;
    resizingRef.current = { key, startX, startWidth };

    const onMouseMove = (moveEvent: MouseEvent) => {
      if (!resizingRef.current) return;
      const diff = moveEvent.clientX - resizingRef.current.startX;
      const nextWidth = Math.max(50, Math.round(resizingRef.current.startWidth + diff));
      setWidths((prev) => ({ ...prev, [resizingRef.current!.key]: nextWidth }));
    };

    const onMouseUp = () => {
      if (resizingRef.current) {
        setWidths((curr) => {
          save(`table-widths:${storageKey}`, curr);
          return curr;
        });
      }
      resizingRef.current = null;
      window.removeEventListener('mousemove', onMouseMove);
      window.removeEventListener('mouseup', onMouseUp);
    };

    window.addEventListener('mousemove', onMouseMove);
    window.addEventListener('mouseup', onMouseUp);
  };
  const [dragRow, setDragRowState] = useState<number | null>(null);
  const dragRowRef = useRef<number | null>(null);
  const setDragRow = (v: number | null) => {
    dragRowRef.current = v;
    setDragRowState(v);
  };
  const [overRow, setOverRow] = useState<{ index: number; after: boolean } | null>(null);
  const [focusKey, setFocusKey] = useState<string | number | null>(null);
  const [selected, setSelected] = useState<Set<string | number>>(new Set());
  const lastClicked = useRef<number | null>(null);
  const [exportOpen, setExportOpen] = useState(false);
  const tableRef = useRef<HTMLTableElement>(null);

  const setSort = (s: Sort) => {
    setSortState(s);
    save(`table-sort:${storageKey}`, s);
  };

  const byKey = new Map(columns.map((c) => [c.key, c]));
  const fullOrder = mergeColumnOrder(order, keys);
  const liveHidden = mergeHidden(hidden, keys);
  const shown = visibleColumnKeys(fullOrder, liveHidden).map((k) => byKey.get(k)!);
  const customOrder = fullOrder.join() !== keys.join() || liveHidden.length > 0;

  // Close the Columns / Export pop-ups on a click outside them or on Escape.
  useEffect(() => {
    if (!columnsOpen && !exportOpen) return;
    const onDown = (e: MouseEvent) => {
      const t = e.target as Node;
      if (columnsRef.current?.contains(t) || exportRef.current?.contains(t)) return;
      setColumnsOpen(false);
      setExportOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setColumnsOpen(false);
        setExportOpen(false);
      }
    };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [columnsOpen, exportOpen]);

  function moveColumnInMenu(from: string, to: string) {
    if (from === to) return;
    const next = fullOrder.filter((k) => k !== from);
    next.splice(next.indexOf(to), 0, from);
    setOrder(next);
    save(`table-columns:${storageKey}`, next);
  }

  function shiftColumn(key: string, by: -1 | 1) {
    const i = fullOrder.indexOf(key);
    const next = moveItem(fullOrder, i, i + by);
    setOrder(next);
    save(`table-columns:${storageKey}`, next);
  }

  // Filter, then sort.
  let visible = extraFilter ? rows.filter(extraFilter.test) : rows;
  visible = searchRows(visible, columns.map((c) => c.searchText ?? c.sortValue ?? (() => '')), query);
  const sortCol = sort ? byKey.get(sort.key) : undefined;
  if (sort && sortCol?.sortValue) visible = sortRows(visible, sortCol.sortValue, sort.dir);

  const filtering = query.trim() !== '' || !!extraFilter?.active;

  // Ticks: only rows still shown count, and changing the filter clears them.
  const visibleKeys = visible.map(rowKey);
  const filterSignature = [...visibleKeys].map(String).sort().join('|');
  useEffect(() => {
    setSelected(new Set());
    lastClicked.current = null;
  }, [filterSignature]);
  const selectedRows = visible.filter((r) => selected.has(rowKey(r)));
  const headerState = selectionState(selected, visibleKeys);
  const clearSelection = () => setSelected(new Set());

  function tick(i: number, shift: boolean, checked: boolean) {
    if (shift && lastClicked.current !== null) setSelected(selectRange(selected, visibleKeys, lastClicked.current, i, checked));
    else {
      const next = new Set(selected);
      if (checked) next.add(visibleKeys[i]);
      else next.delete(visibleKeys[i]);
      setSelected(next);
    }
    lastClicked.current = i;
  }

  // Export: shown columns in their current order, rows as filtered and sorted (or only the ticked ones).
  function exportTable(kind: 'csv' | 'xlsx' | 'pdf') {
    const cols = shown.filter((c) => !c.noExport);
    const value = (c: Column<T>, r: T): CsvValue => {
      const v = c.exportValue ? c.exportValue(r) : c.sortValue ? c.sortValue(r) : c.searchText ? c.searchText(r) : undefined;
      return v === null || v === undefined || (typeof v === 'number' && Number.isNaN(v)) ? '' : v;
    };
    const source = selectedRows.length > 0 ? selectedRows : visible;
    const data = source.map((r) => cols.map((c) => value(c, r)));
    const name = fileSafe(exportName ?? `${noun[1]}-${todayIso()}`) + (selectedRows.length > 0 ? '-selected' : '');
    if (kind === 'csv') downloadCsv(`${name}.csv`, cols.map((c) => c.label), data);
    else if (kind === 'pdf') {
      const title = (exportName ?? noun[1]).replace(/-/g, ' ').replace(/^./, (x) => x.toUpperCase());
      void downloadTablePdf(`${name}.pdf`, title, cols.map((c) => c.label), data);
    } else downloadXlsx(`${name}.xlsx`, noun[1].replace(/^./, (x) => x.toUpperCase()), cols.map((c) => c.label), data);
    setExportOpen(false);
  }
  const canDragRows = !!onReorder && !sort && !filtering;

  // Keep keyboard focus on the moved row's handle.
  useEffect(() => {
    if (focusKey === null) return;
    tableRef.current?.querySelector<HTMLElement>(`[data-handle="${CSS.escape(String(focusKey))}"]`)?.focus();
    setFocusKey(null);
  }, [focusKey, rows]);

  function moveRow(from: number, to: number) {
    if (!onReorder || to < 0 || to >= visible.length || from === to) return;
    onReorder(moveItem(visible.map(rowKey), from, to));
  }

  function dropColumn(target: string) {
    const from = dragColRef.current;
    if (!from || from === target) return;
    const next = fullOrder.filter((k) => k !== from);
    next.splice(next.indexOf(target), 0, from);
    setOrder(next);
    save(`table-columns:${storageKey}`, next);
  }

  function resetColumns() {
    setOrder(keys);
    save(`table-columns:${storageKey}`, keys);
    setHidden([]);
  }

  function clearFilters() {
    setQuery('');
    extraFilter?.clear();
  }

  const endRowDrag = () => {
    setDragRow(null);
    setOverRow(null);
  };

  const count = (n: number) => `${n} ${n === 1 ? noun[0] : noun[1]}`;

  return (
    <div className="data-table">
      {/* While rows are ticked, the selection bar takes the place of the search row, so the table does not move. */}
      {selectable && selectedRows.length > 0 ? (
        <div className="selection-bar" role="status">
          {title}
          <strong>{selectedRows.length} selected</strong>
          <button type="button" className="link" onClick={clearSelection}>Clear</button>
          <span className="selection-actions">
            <button type="button" className="btn btn-utility" onClick={() => exportTable('xlsx')}><Download size={15} aria-hidden /> Export selected (Excel)</button>
            <button type="button" className="btn btn-utility" onClick={() => exportTable('csv')}><Download size={15} aria-hidden /> Export selected (CSV)</button>
            <button type="button" className="btn btn-utility" onClick={() => exportTable('pdf')}><Download size={15} aria-hidden /> Export selected (PDF)</button>
            {bulkActions?.(selectedRows, clearSelection)}
          </span>
        </div>
      ) : (
        <div className={`table-tools${toolbarActions ? ' has-actions' : ''}`}>
          {title}
          <input className="table-search" type="search" value={query} placeholder={searchPlaceholder} aria-label={searchPlaceholder} onChange={(e) => setQuery(e.target.value)} />
          {extraFilter?.controls}
          <span className="table-count muted" style={{ marginLeft: 'auto' }}>
            {!hideCount && (filtering ? `Showing ${visible.length} of ${count(rows.length)}` : count(rows.length))}
            {filtering && (
              <button type="button" className="link" onClick={clearFilters}>Clear filters</button>
            )}
          </span>
          <Popover label={liveHidden.length > 0 ? `Columns ${shown.length}/${keys.length}` : 'Columns'} icon={Columns3} badge={liveHidden.length || undefined} ariaLabel="Manage columns" minWidth={300} maxWidth={360}>
            {(close) => (
              <>
                <div className="dd-options columns-pop">
                  <div className="muted small" style={{ marginBottom: 8 }}>Tick to show. Drag ⋮⋮ or use ↑ ↓ to reorder.</div>
                  <ul className="columns-list">
                    {fullOrder.map((k, i) => {
                      const c = byKey.get(k)!;
                      const isHidden = liveHidden.includes(k);
                      const lastVisible = !isHidden && shown.length === 1;
                      return (
                        <li
                          key={k}
                          className={dragMenuCol === k ? 'dragging' : ''}
                          draggable
                          onDragStart={(e) => {
                            setDragMenuCol(k);
                            e.dataTransfer.effectAllowed = 'move';
                            e.dataTransfer.setData('text/plain', c.label);
                          }}
                          onDragOver={(e) => e.preventDefault()}
                          onDrop={(e) => {
                            e.preventDefault();
                            if (dragMenuCol) moveColumnInMenu(dragMenuCol, k);
                            setDragMenuCol(null);
                          }}
                          onDragEnd={() => setDragMenuCol(null)}
                        >
                          <GripVertical size={16} className="grip" aria-hidden />
                          <label className="check" title={lastVisible ? 'At least one column must stay visible' : undefined}>
                            <input type="checkbox" data-focusable checked={!isHidden} disabled={lastVisible} onChange={() => setHidden(toggleHidden(liveHidden, k, keys))} />
                            {c.label}
                          </label>
                          <span className="col-move">
                            <button type="button" aria-label={`Move ${c.label} up`} disabled={i === 0} onClick={() => shiftColumn(k, -1)}>↑</button>
                            <button type="button" aria-label={`Move ${c.label} down`} disabled={i === fullOrder.length - 1} onClick={() => shiftColumn(k, 1)}>↓</button>
                          </span>
                        </li>
                      );
                    })}
                  </ul>
                  <button type="button" className="dd-clear dd-small" data-focusable disabled={liveHidden.length === 0} onClick={() => setHidden([])}><Eye size={15} aria-hidden /> Show all</button>
                </div>
                <div className="dd-footer">
                  <button type="button" className="dd-clear" data-focusable disabled={!customOrder} onClick={resetColumns}>Reset</button>
                  <button type="button" className="dd-apply" data-focusable onClick={() => close(true)}>Done</button>
                </div>
              </>
            )}
          </Popover>
          <Popover label={selectedRows.length > 0 ? `Export ${selectedRows.length}` : 'Export'} icon={Download} role="menu" disabled={visible.length === 0} minWidth={240} maxWidth={280}>
            {(close) => (
              <div className="dd-menu" role="menu">
                <div className="muted small dd-menu-note">{selectedRows.length > 0 ? `${count(selectedRows.length)} ticked` : `${count(visible.length)}${filtering ? ' shown' : ''}`}</div>
                <button type="button" role="menuitem" data-focusable onClick={() => { exportTable('xlsx'); close(true); }}><FileSpreadsheet size={18} aria-hidden /> Excel (.xlsx)</button>
                <button type="button" role="menuitem" data-focusable onClick={() => { exportTable('csv'); close(true); }}><FileText size={18} aria-hidden /> CSV (.csv)</button>
                <button type="button" role="menuitem" data-focusable onClick={() => { exportTable('pdf'); close(true); }}><FileDown size={18} aria-hidden /> PDF (.pdf)</button>
              </div>
            )}
          </Popover>
          {toolbarActions}
        </div>

      )}

      <div className="table-scroll">
        <table ref={tableRef}>
          <thead>
            <tr>
              {selectable && (
                <th className="select-col">
                  <input
                    type="checkbox"
                    aria-label={headerState === 'all' ? 'Untick all rows' : 'Tick all rows shown'}
                    checked={headerState === 'all' && visible.length > 0}
                    ref={(el) => {
                      if (el) el.indeterminate = headerState === 'some';
                    }}
                    disabled={visible.length === 0}
                    onChange={() => setSelected(headerState === 'all' ? new Set() : new Set(visibleKeys))}
                  />
                </th>
              )}
              {onReorder && <th className="drag-col"><span className="sr-only">Move</span></th>}
              {shown.map((c) => {
                const active = sort?.key === c.key;
                const colW = widths[c.key] ?? c.width;
                const widthStyle = colW !== undefined ? { width: typeof colW === 'number' ? `${colW}px` : colW } : undefined;
                return (
                  <th
                    key={c.key}
                    style={widthStyle}
                    className={[c.className ?? '', c.sortValue ? 'sortable' : '', active ? 'sorted' : '', overCol === c.key && dragCol !== c.key ? 'col-drop' : '', dragCol === c.key ? 'dragging' : ''].join(' ')}
                    aria-sort={active ? (sort!.dir === 'asc' ? 'ascending' : 'descending') : undefined}
                    draggable
                    title={c.sortValue ? 'Click to sort · drag to move this column' : 'Drag to move this column'}
                    onDragStart={(e) => {
                      setDragCol(c.key);
                      e.dataTransfer.effectAllowed = 'move';
                      e.dataTransfer.setData('text/plain', c.label);
                    }}
                    onDragOver={(e) => {
                      if (dragColRef.current === null) return;
                      e.preventDefault();
                      setOverCol(c.key);
                    }}
                    onDragLeave={() => setOverCol((k) => (k === c.key ? null : k))}
                    onDrop={(e) => {
                      e.preventDefault();
                      dropColumn(c.key);
                      setDragCol(null);
                      setOverCol(null);
                    }}
                    onDragEnd={() => {
                      setDragCol(null);
                      setOverCol(null);
                    }}
                  >
                    {c.sortValue ? (
                      <button type="button" className="th-sort" onClick={() => setSort(nextSort(sort, c.key))}>
                        {c.label}
                        <span className={`sort-icon ${active ? 'on' : ''}`} aria-hidden>
                          {active ? (sort!.dir === 'asc' ? '↑' : '↓') : '↕'}
                        </span>
                      </button>
                    ) : (
                      c.label
                    )}
                    <div
                      className="col-resizer"
                      draggable={false}
                      title="Drag to resize column · double-click to reset"
                      onMouseDown={(e) => startResize(c.key, e)}
                      onDoubleClick={(e) => {
                        e.stopPropagation();
                        setWidths((prev) => {
                          const next = { ...prev };
                          delete next[c.key];
                          save(`table-widths:${storageKey}`, next);
                          return next;
                        });
                      }}
                    />
                  </th>
                );
              })}
              {actions && (
                <th className="actions-col" style={{ width: widths['__actions'] || undefined }}>
                  Action
                  <div
                    className="col-resizer"
                    draggable={false}
                    title="Drag to resize column · double-click to reset"
                    onMouseDown={(e) => startResize('__actions', e)}
                    onDoubleClick={(e) => {
                      e.stopPropagation();
                      setWidths((prev) => {
                        const next = { ...prev };
                        delete next['__actions'];
                        save(`table-widths:${storageKey}`, next);
                        return next;
                      });
                    }}
                  />
                </th>
              )}
            </tr>
          </thead>
          <tbody>
            {visible.map((row, i) => {
              const k = rowKey(row);
              const cls = [
                rowClassName?.(row) ?? '',
                dragRow === i ? 'row-dragging' : '',
                overRow?.index === i && dragRow !== i ? (overRow.after ? 'row-drop-after' : 'row-drop-before') : '',
                selected.has(k) ? 'row-selected' : '',
              ].join(' ');
              return (
                <tr
                  key={k}
                  className={cls}
                  onKeyDown={(e) => {
                    if (!canDragRows || !e.altKey || (e.key !== 'ArrowUp' && e.key !== 'ArrowDown')) return;
                    e.preventDefault();
                    moveRow(i, e.key === 'ArrowUp' ? i - 1 : i + 1);
                    setFocusKey(k);
                  }}
                  onDragOver={(e) => {
                    if (dragRowRef.current === null) return;
                    e.preventDefault();
                    const r = e.currentTarget.getBoundingClientRect();
                    setOverRow({ index: i, after: e.clientY > r.top + r.height / 2 });
                  }}
                  onDrop={(e) => {
                    e.preventDefault();
                    const from = dragRowRef.current;
                    const r = e.currentTarget.getBoundingClientRect();
                    if (from !== null) moveRow(from, dropIndex(from, i, e.clientY > r.top + r.height / 2));
                    endRowDrag();
                  }}
                  onDragEnd={endRowDrag}
                >
                  {selectable && (
                    <td className="select-col">
                      <input
                        type="checkbox"
                        aria-label={`Tick row ${i + 1}`}
                        checked={selected.has(k)}
                        onClick={(e) => {
                          e.stopPropagation();
                          tick(i, e.shiftKey, e.currentTarget.checked);
                        }}
                        onChange={() => {}}
                      />
                    </td>
                  )}
                  {onReorder && (
                    <td className="drag-col">
                      <span
                        role="button"
                        tabIndex={0}
                        className="drag-handle"
                        draggable={canDragRows}
                        data-handle={k}
                        aria-disabled={!canDragRows}
                        title={canDragRows ? 'Drag to move, or press Alt+↑ / Alt+↓' : 'Clear the sort and filters to move rows'}
                        aria-label={`Move row ${i + 1}. Alt+Up or Alt+Down to move.`}
                        onDragStart={(e) => {
                          if (!canDragRows) return e.preventDefault();
                          setDragRow(i);
                          e.dataTransfer.effectAllowed = 'move';
                          e.dataTransfer.setData('text/plain', String(k));
                          const tr = e.currentTarget.closest('tr');
                          if (tr) e.dataTransfer.setDragImage(tr, 16, tr.offsetHeight / 2);
                        }}
                        onDragEnd={endRowDrag}
                        onKeyDown={(e) => {
                          if (!canDragRows || e.altKey || (e.key !== 'ArrowUp' && e.key !== 'ArrowDown')) return;
                          e.preventDefault();
                          e.stopPropagation();
                          moveRow(i, e.key === 'ArrowUp' ? i - 1 : i + 1);
                          setFocusKey(k);
                        }}
                      >
                        ⋮⋮
                      </span>
                    </td>
                  )}
                  {shown.map((c) => {
                    const colW = widths[c.key] ?? c.width;
                    const widthStyle = colW !== undefined ? { width: typeof colW === 'number' ? `${colW}px` : colW } : undefined;
                    return (
                      <td key={c.key} className={`text-center ${c.className ?? ''}`} style={widthStyle}>{c.render(row)}</td>
                    );
                  })}
                  {actions && <td className="actions">{actions(row)}</td>}
                </tr>
              );
            })}
            {visible.length === 0 && (
              <tr className="empty-row">
                <td colSpan={shown.length + (selectable ? 1 : 0) + (onReorder ? 1 : 0) + (actions ? 1 : 0)} className="muted">
                  {rows.length === 0 ? emptyText ?? `No ${noun[1]} yet.` : `No ${noun[1]} match these filters.`}
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      {(customOrder || (onReorder && !canDragRows && rows.length > 1)) && (
        <div className="table-foot">
          {onReorder && !canDragRows && rows.length > 1 && (
            <span className="muted small">To drag rows into your own order, clear the sort{filtering ? ' and filters' : ''} first.</span>
          )}
          {customOrder && (
            <button type="button" className="link small" onClick={resetColumns}>{liveHidden.length > 0 ? `${liveHidden.length} hidden · reset columns` : 'Reset column order'}</button>
          )}
        </div>
      )}
    </div>
  );
}
