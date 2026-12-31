import { articleDirectory } from "../articlePaths";

// Kept in pages/ because the bundled images are resolved relative to this folder.
export function staticImage(directory) {
  try {
    return require(`${directory}미리보기.png`);
  } catch {
    return require(`${directory}배경.png`);
  }
}

export function articleImage(post) {
  return post.thumbnailImageUrl || post.coverImageUrl
    || (post.isLegacyStatic !== false ? staticImage(`./${articleDirectory(post)}/`) : undefined);
}
