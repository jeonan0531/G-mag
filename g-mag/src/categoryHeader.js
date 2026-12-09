import defaultImage from "./assets/배경.png";
import life from "./assets/categories/life.jpg";
import arts from "./assets/categories/arts.jpg";
import society from "./assets/categories/society.jpg";
import language from "./assets/categories/language.jpg";
import { CATEGORIES } from "./articleMeta";

const DEFAULT_SUBTITLE = "충남대학교 독어독문학과 웹메거진 동아리";
const BACKGROUNDS = { life, arts, society, language };

// Header background and subtitle for the home and article-list category tabs ("all" keeps the original header).
export function categoryHeader(id) {
  const category = CATEGORIES.find(c => c.id === id);
  if (!category) return { backgroundUrl: defaultImage, subtitle: DEFAULT_SUBTITLE };
  return { backgroundUrl: BACKGROUNDS[id], subtitle: category.subtitle };
}
