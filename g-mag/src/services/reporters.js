import { isSupabaseConfigured, supabase } from "../lib/supabase";
import { normalizeUsername, validateUsername } from "../lib/authIdentity";
import { avatarSource, validateLinks } from "../lib/safeLinks";
import { publishedBy, staticArticles } from "./articles";

const publicFields = "id,username,name,cohorts,bio,avatar_url,links";

export function reporterRedirectPath(username) {
  const normalized = normalizeUsername(username);
  return normalized !== username && validateUsername(normalized) ? `/reporter/${normalized}` : null;
}

function staticProfiles() {
  const profiles = new Map();
  for (const { reporterUsername: username, reporter: name, cohort } of staticArticles) {
    const profile = profiles.get(username) || {
      id: username, username, name, cohorts: [], bio: "", avatar_url: null, links: {}, articleCount: 0,
    };
    const label = cohort || "기존";
    if (!profile.cohorts.includes(label)) profile.cohorts.unshift(label);
    profile.articleCount++;
    profiles.set(username, profile);
  }
  return [...profiles.values()];
}

async function read(request) {
  const { data, error } = await request;
  if (error) throw error;
  return data;
}

export async function fetchReporters() {
  let profiles;
  if (isSupabaseConfigured) {
    // The public view filters inactive accounts without publications. An active
    // newcomer with no articles must still appear, without exposing is_active.
    const [rows, articles] = await Promise.all([
      read(supabase.from("gmag_public_reporters").select(publicFields)),
      read(supabase.from("gmag_articles").select("reporter_id").eq("status", "published")),
    ]);
    const counts = new Map();
    for (const { reporter_id } of articles) counts.set(reporter_id, (counts.get(reporter_id) || 0) + 1);
    profiles = rows.map(row => ({ ...row, articleCount: counts.get(row.id) || 0 }));
  } else {
    profiles = staticProfiles();
  }
  return profiles.sort((a, b) => a.name.localeCompare(b.name, "ko"));
}

async function loadProfile(username) {
  const profile = isSupabaseConfigured
    ? await read(supabase.from("gmag_public_reporters").select(publicFields).eq("username", username).maybeSingle())
    : staticProfiles().find(row => row.username === username);
  if (!profile) return null;
  const articles = await publishedBy(profile);
  return { ...profile, articles, articleCount: articles.length };
}

// Share a single in-flight profile between the page and AnalyticsTracker.
const pending = new Map();
export function fetchReporterByUsername(value) {
  const username = normalizeUsername(value);
  if (!validateUsername(username)) return Promise.resolve(null);
  if (!pending.has(username)) {
    pending.set(username, loadProfile(username).finally(() => pending.delete(username)));
  }
  return pending.get(username);
}

export async function updateMyProfile(reporterId, { bio, avatar_url, links }) {
  const profile = { bio: bio.trim(), avatar_url: avatarSource(avatar_url), links: validateLinks(links) };
  if (avatar_url && !profile.avatar_url) throw new Error("사진 주소를 확인해 주세요.");
  const { user } = await read(supabase.auth.getUser());
  if (!user) throw new Error("다시 로그인해 주세요.");
  return read(supabase.from("gmag_reporters").update(profile)
    .eq("id", reporterId).eq("auth_user_id", user.id).eq("is_active", true)
    .select(publicFields).single());
}
