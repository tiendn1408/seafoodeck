import { setFront, useFront, type Front } from './frontSetting';

const FRONTS: [Front, string][] = [
  ['vi', 'Tên Việt và ảnh'],
  ['photo', 'Chỉ ảnh'],
  ['foreign', 'Tên nước ngoài'],
];

/** Which side comes first, for the card on screen (until it is flipped) and the ones after it. */
export function FrontPicker() {
  const front = useFront();
  return (
    <fieldset className="flash-fronts">
      <legend className="study-visually-hidden">Mặt trước của thẻ</legend>
      {FRONTS.map(([value, label]) => (
        <label key={value}>
          <input
            type="radio"
            name="flash-front"
            checked={front === value}
            onChange={() => setFront(value)}
          />
          <span>{label}</span>
        </label>
      ))}
    </fieldset>
  );
}
