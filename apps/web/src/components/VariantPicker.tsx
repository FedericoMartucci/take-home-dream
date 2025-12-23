"use client";

import { useAppDispatch, useAppSelector } from "../store/store";
import { setActiveVariant, setCompareVariant } from "../store/layoutSlice";

export function VariantPicker({ onActiveChange }: { onActiveChange?: () => void }) {
  const dispatch = useAppDispatch();
  const { variants, activeVariantId, compareVariantId } = useAppSelector((s) => s.layout);

  if (!variants.length) return <div className="small">No variants yet.</div>;

  return (
    <div className="variantList">
      {variants.map((v, idx) => {
        const active = v.id === activeVariantId;
        const compare = v.id === compareVariantId;
        return (
          <div key={v.id} className={active ? "variantItem active" : "variantItem"}>
            <div className="variantHeader">
              <div>
                <div className="variantName">Variant {idx + 1}</div>
                <div className="variantMeta">
                  {v.strategy} · {v.rooms.length} rooms
                </div>
              </div>
              <div className="variantScore">{v.score.total.toFixed(1)}</div>
            </div>
              <div className="variantActions">
              <button
                className={active ? "primary" : "ghost"}
                onClick={() => {
                  dispatch(setActiveVariant(v.id));
                  onActiveChange?.();
                }}
              >
                View
              </button>
              <button
                className={compare ? "chip active" : "chip"}
                onClick={() => dispatch(setCompareVariant(compare ? null : v.id))}
              >
                {compare ? "Comparing" : "Compare"}
              </button>
            </div>
          </div>
        );
      })}
    </div>
  );
}
