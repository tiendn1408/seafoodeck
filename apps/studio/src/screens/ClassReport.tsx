import { useEffect, useId, useState } from 'react';
import { api } from '@web/pilot/api';
import { ErrorNote } from '@web/learner/ErrorNote';
import { skillLabel } from '@web/learner/skillLabel';
import type { ClassReportData, ReportDays } from '../api';
import { useScrollEdges } from './ManagerLearners';
import './users.css';
import './manager.css';

const RANGES: { id: ReportDays; label: string }[] = [
  { id: '7', label: '7 ngày' },
  { id: '30', label: '30 ngày' },
  { id: 'all', label: 'Tất cả' },
];
const RANGE_TEXT: Record<ReportDays, string> = {
  '7': 'trong 7 ngày qua',
  '30': 'trong 30 ngày qua',
  all: 'từ trước đến nay',
};
const percent = new Intl.NumberFormat('vi-VN', { style: 'percent', maximumFractionDigits: 1 });
const count = new Intl.NumberFormat('vi-VN');

/** The skills the learner app names; anything else is shown as the API sent it. */
const KNOWN_SKILL = /^(?:(?:name|match):(?:en|ja|scientific)|listening|image|hs)$/;
export function skillName(skill: string) {
  return KNOWN_SKILL.test(skill) ? skillLabel(skill) : skill;
}
/** A rate as a percent; no attempts gives a dash, never NaN. */
function rate(part: number, whole: number) {
  return whole > 0 ? percent.format(part / whole) : '—';
}

/**
 * Studio class report: aggregate figures of the students' first answers (no learner identity)
 * and the items most often missed, for 7 days, 30 days or all time, with a CSV export.
 */
export function ClassReport() {
  const [days, setDays] = useState<ReportDays>('30'),
    [reload, setReload] = useState(0);
  const [data, setData] = useState<ClassReportData | null>(null),
    [settled, setSettled] = useState<{ key: string; error: string } | null>(null);
  const ids = useId();
  const [scrollRef, edges] = useScrollEdges(data);

  const query = new URLSearchParams({ days }).toString();
  const path = '/manager/report?' + query;
  const csvHref = '/api/v1/manager/report.csv?' + query;
  const key = `${path}#${reload}`;
  const loading = settled?.key !== key;
  const loadError = settled?.key === key ? settled.error : '';
  useEffect(() => {
    const ctrl = new AbortController();
    let current = true;
    api<ClassReportData>(path, undefined, ctrl.signal)
      .then((d) => {
        if (!current) return;
        setData(d);
        setSettled({ key, error: '' });
      })
      .catch((e: Error) => {
        if (current && e.name !== 'AbortError') setSettled({ key, error: e.message });
      });
    return () => {
      current = false;
      ctrl.abort();
    };
  }, [path, key]);

  return (
    <div className="users-admin manager-report">
      <header className="users-head">
        <div>
          <h1>Báo cáo</h1>
          <p>
            Cả nhóm học viên đang nhầm ở đâu. Bảng và độ chính xác tính câu trả lời đầu tiên cho mỗi
            mục trong một phiên học thường của học viên có tài khoản đang mở; không tính phiên làm
            lại câu sai, câu bỏ qua và thẻ tự đánh giá. Cùng học viên làm cùng mục ở nhiều phiên (kể
            cả phiên ôn) thì mỗi phiên tính một lượt; Ghép tên tính từng cặp. Số học viên có học
            trong 7 ngày tính mọi câu trả lời không bỏ qua (kể cả làm lại và thẻ) trong 168 giờ gần
            nhất, nên có thể lệch nhẹ so với bảng Học viên (tính theo ngày giờ Việt Nam). Khách dùng
            thử không có trong báo cáo.
          </p>
        </div>
        <a className="users-secondary manager-csv" href={csvHref}>
          Xuất CSV
        </a>
      </header>

      <div className="manager-filters" role="group" aria-labelledby={ids + 'range'}>
        <span className="manager-filters-label" id={ids + 'range'}>
          Khoảng thời gian
        </span>
        {RANGES.map((r) => (
          <button
            key={r.id}
            type="button"
            className="manager-chip"
            aria-pressed={days === r.id}
            onClick={() => setDays(r.id)}
          >
            {r.label}
          </button>
        ))}
      </div>

      {loadError ? (
        <ErrorNote message={loadError} retry={() => setReload((n) => n + 1)} />
      ) : !data ? (
        <p role="status" className="users-muted">
          Đang tải báo cáo…
        </p>
      ) : (
        <>
          {loading && (
            <p role="status" className="users-count">
              Đang tải…
            </p>
          )}
          <dl className="manager-report-summary">
            <div className="manager-stat">
              <dt>Học viên có học trong 7 ngày</dt>
              <dd>{count.format(data.summary.activeLearners7d)}</dd>
            </div>
            <div className="manager-stat">
              <dt>Số phiên {RANGE_TEXT[data.days] ?? ''}</dt>
              <dd>{count.format(data.summary.sessions)}</dd>
            </div>
            <div className="manager-stat manager-stat-wide">
              <dt>Độ chính xác theo kỹ năng</dt>
              <dd>
                {data.summary.accuracyBySkill.length === 0 ? (
                  <span className="users-muted">Chưa có lượt trả lời.</span>
                ) : (
                  <ul className="manager-skills">
                    {data.summary.accuracyBySkill.map((s) => (
                      <li key={s.skill} data-skill={s.skill}>
                        <span>{skillName(s.skill)}</span>
                        <strong>{rate(s.correct, s.attempts)}</strong>
                        {s.attempts > 0 && (
                          <span className="users-muted">
                            {s.correct}/{s.attempts} đúng
                          </span>
                        )}
                      </li>
                    ))}
                  </ul>
                )}
              </dd>
            </div>
          </dl>

          <h2 className="manager-report-title" id={ids + 'weak'}>
            Các mục hay sai nhất
          </h2>
          {data.weakest.length === 0 ? (
            <p className="users-empty">
              Chưa đủ dữ liệu: cần ít nhất 3 lượt từ 2 học viên cho mỗi mục.
            </p>
          ) : (
            <div
              className="manager-scrollbox"
              data-more-start={edges.start || undefined}
              data-more-end={edges.end || undefined}
            >
              <div
                className="manager-scroll"
                ref={scrollRef}
                role="region"
                aria-labelledby={ids + 'weak'}
                tabIndex={0}
              >
                <table className="manager-table manager-report-table">
                  <caption className="users-sr">
                    Các mục hay sai nhất, tỉ lệ sai cao nhất trước
                  </caption>
                  <thead>
                    <tr>
                      <th scope="col">Mục</th>
                      <th scope="col">Kỹ năng</th>
                      <th scope="col" className="manager-num">
                        Số học viên
                      </th>
                      <th scope="col" className="manager-num">
                        Số lượt
                      </th>
                      <th scope="col" className="manager-num">
                        Số sai
                      </th>
                      <th scope="col" className="manager-num">
                        Tỉ lệ sai
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.weakest.map((w) => (
                      <tr
                        key={`${w.targetId} ${w.skill}`}
                        data-target={w.targetId}
                        data-skill={w.skill}
                      >
                        <th scope="row" className="manager-report-label">
                          {w.label}
                        </th>
                        <td>{skillName(w.skill)}</td>
                        <td className="manager-num">{w.learners}</td>
                        <td className="manager-num">{w.attempts}</td>
                        <td className="manager-num">{w.wrong}</td>
                        <td className="manager-num">{percent.format(w.wrongRate)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
}
