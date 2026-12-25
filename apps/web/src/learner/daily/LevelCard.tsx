import type { MeDaily } from '../../pilot/api';
import { Gauge } from '../Gauge';
import './daily.css';

const vn = (n: number) => n.toLocaleString('vi-VN');

/** The learner's level, lifetime points and the way to the next level (none at the top). */
export function LevelCard({ points, level }: Pick<MeDaily, 'points' | 'level'>) {
  const { name, from, next } = level;
  return (
    <section className="level-card" aria-labelledby="level-title">
      <h2 id="level-title" className="ice-h2">
        Cấp nghề biển
      </h2>
      <p className="level-now">
        <strong>{name}</strong> <span>{vn(points)} điểm</span>
      </p>
      {next && (
        <>
          <Gauge value={(points - from) / (next.from - from)} color="var(--action)" />
          <p className="level-next">
            Tới {next.name} còn {vn(next.from - points)} điểm
          </p>
        </>
      )}
    </section>
  );
}
