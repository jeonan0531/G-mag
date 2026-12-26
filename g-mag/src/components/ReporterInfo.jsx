import { useState } from "react";
import { avatarSource } from "../lib/safeLinks";

export const linkLabels = new Map([["website", "웹사이트"], ["instagram", "인스타그램"], ["email", "이메일"]]);

export function Avatar({ reporter, preview }) {
  const [broken, setBroken] = useState(null);
  const src = preview || avatarSource(reporter.avatar_url);
  return <span className="reporter-avatar" aria-hidden="true">
    {src && src !== broken
      ? <img src={src} alt="" onError={() => setBroken(src)} />
      : reporter.name.slice(0, 1)}
  </span>;
}

export function Cohorts({ reporter }) {
  if (!reporter.cohorts?.length) return null;
  return <span className="reporter-cohorts">
    {reporter.cohorts.map(value => <span key={value}>{value === "기존" ? "이전 기수" : value}</span>)}
  </span>;
}

export function PrivacyNotice() {
  return <p className="desk-notice">본 계정은 젊은 매거진 기자단 전용이며, 로그인 식별자 외 별도의 개인정보를 수집하지 않습니다. 프로필에 입력한 이름·기수·사진·소개·링크는 매거진 지면에 공개됩니다.</p>;
}
