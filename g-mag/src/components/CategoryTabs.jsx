import { ALL, CATEGORIES } from "../articleMeta";
import "../article.css";

const TABS = [{ id: ALL, name: "전체" }, ...CATEGORIES];

export default function CategoryTabs({ selected, onSelect }) {
  return (
    <div className="category-tabs">
      <div className="category-tabs__scroll">
        <div className="category-tabs__list" role="group" aria-label="기사 분야">
          {TABS.map(tab => (
            <button key={tab.id} type="button" aria-pressed={tab.id === selected}
              onClick={() => { if (tab.id !== selected) onSelect(tab.id); }}>
              {tab.name}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
