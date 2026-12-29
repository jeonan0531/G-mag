import { useEffect } from "react";
import { Link } from "react-router-dom";
import { jangInterview } from "./interview";
import ShareButton from "../../../components/ShareButton";
import "../../../article.css";
import "../../이군호/1/interview.css";

function Question({ number, children }) {
  return (
    <div id={`q${number}`} className="interview-question">
      <span className="interview-speaker">Q{number} · 이지민, 안희원</span>
      <p>{children}</p>
    </div>
  );
}

function Answer({ children }) {
  return (
    <div className="interview-answer">
      <span className="interview-speaker">장채홍 선배</span>
      {children}
    </div>
  );
}

const sections = [
  {
    title: "도입 · 지원 동기",
    content: (
      <>
        <Question number={1}>
          간단한 자기소개와 함께, 언제 어느 도시의 어느 대학으로 다녀오셨는지 말씀해 주세요. 그 대학을 선택한 이유는 무엇인가요?
        </Question>
        <Answer>
          <p>
            안녕하세요. 독어독문학과 24학번 장채홍입니다. 저는 2025년 2학기에 한 학기 동안 독일 튀빙겐 대학교에서 교환학생으로 생활했습니다.
          </p>
          <p>
            튀빙겐 대학교를 선택한 이유는 대도시보다는 소도시에서 독일의 일상과 현지 문화를 더 가까이 경험하고 싶었기 때문입니다.
            또한 튀빙겐 대학교는 한국학과를 통해 현지 학생들과 교류할 수 있는 프로그램이 잘 마련되어 있다는 점도 매력적으로 다가와 선택하게 되었습니다.
          </p>
        </Answer>

        <Question number={2}>
          교환학생에 지원하게 된 계기는 무엇이었나요?
        </Question>
        <Answer>
          <p>
            개인적으로 대학교에 입학하면서 꼭 해보고 싶었던 경험이 교환학생이었습니다.
            단순히 해외를 여행하는 것을 넘어, 다른 나라에서 직접 생활하며 새로운 문화를 경험하고 다양한 사람들을 만나고 싶었습니다.
            평소 외국에서 살아보는 것에 대한 로망도 있었기 때문에 교환학생에 지원하게 되었습니다.
          </p>
        </Answer>

        <figure className="interview-portrait">
          <img
            src={require("./네카어강-케밥.webp")}
            alt="튀빙겐 네카어강변 나무 그늘 아래에서 케밥을 들고 찍은 사진"
            width="990"
            height="1320"
            loading="lazy"
          />
        </figure>
      </>
    ),
  },
  {
    title: "준비 과정",
    content: (
      <>
        <Question number={3}>
          선발 과정은 어땠고, 학점이나 어학 성적은 어느 정도 필요했나요?
        </Question>
        <Answer>
          <p>
            성적증명서, 외국어 성적증명서, 수학계획서 등의 서류를 제출해야 했고 별도의 면접은 없었습니다.
            학점은 4.5 만점 기준 3.0 이상이면 지원할 수 있었고, 튀빙겐 대학교의 경우 독일어 B2 또는 TOEIC 850점 이상의 어학 성적이 필요했습니다.
            IELTS나 TOEFL 성적으로도 지원할 수 있었는데, 정확한 기준 점수는 기억나지 않습니다.
          </p>
          <p>
            한 가지 팁을 드리자면, 국제교류본부에서 운영하는 교환학생 도우미와 같은 프로그램에 참여하면 가산점을 받을 수 있습니다.
            프로그램에 참여한 후 발급받은 참가증명서를 제출하면 되니, 지원을 준비하시는 분들은 이런 프로그램도 미리 알아보시면 좋을 것 같습니다.
          </p>
        </Answer>

        <Question number={4}>
          한 학기 비용은 대략 얼마였고, 장학금 같은 지원은 받으셨나요?
        </Question>
        <Answer>
          <p>
            생활비, 여행비, 비행기 왕복편 등 교환학생 총 비용은 약 2,000만 원 정도 들었습니다.
            장학금으로 충대에서 56만 원 지원받았습니다.
          </p>
        </Answer>
      </>
    ),
  },
  {
    title: "학업",
    content: (
      <>
        <Question number={5}>
          학점 인정은 어떻게 받으셨나요?
        </Question>
        <Answer>
          <p>
            학점 인정을 받기 위해서는 서류를 총 두 번 제출해야 합니다. 학기 시작 전 한 번, 학기 종료 후 한 번 제출하는 방식입니다.
          </p>
          <p>
            먼저 학기 시작 전 제출하는 서류는 파견 대학에서 수강신청을 마친 후 작성해야 합니다.
            저는 독일 대학의 수강신청 기간이 이미 현지에 도착한 이후였기 때문에, 독일에서 서류를 작성한 뒤 이메일로 제출했습니다.
          </p>
          <p>
            두 번째는 학기 종료 후 제출하는 서류입니다. 파견 대학에서 최종 성적이 모두 나온 후 제출하면 됩니다.
            저는 성적을 확인한 뒤 한국으로 귀국해서 학과 사무실에 직접 방문해 서류를 제출했습니다.
          </p>
        </Answer>

        <Question number={6}>
          어떤 수업을 들으셨고, 가장 기억에 남는 수업은 무엇인가요?
        </Question>
        <Answer>
          <p>
            정규학기가 시작되기 전에 어학코스 수업을 들었고, 정규학기에는 독일어 말하기 수업과 A2-B1 집중 수업을 수강했습니다.
          </p>
          <p>
            가장 기억에 남는 수업은 정규학기 전에 들었던 어학코스입니다.
            오전에는 독일어를 배우고, 오후에는 게임이나 도시 탐방 등 다양한 활동을 매일 진행했습니다.
            덕분에 여러 나라에서 온 친구들과 자연스럽게 친해질 수 있었고, 친구들과 함께 어울리며 즐겁게 독일어를 배웠던 기억이 아직도 생생합니다.
          </p>
          <p>
            물론 매일 학교에 나가 수업을 듣는 것이 힘들 때도 있었지만, 다 같이 소풍을 가거나 음식을 직접 만들어 함께 식사하는 시간도 있었습니다.
            단순히 언어만 배우는 것을 넘어 다양한 나라의 친구들과 추억을 쌓을 수 있었던 정말 행복한 경험이었습니다.
          </p>
        </Answer>

        <div className="article-photo-pair">
          <figure>
            <img
              src={require("./어학코스-다과.webp")}
              alt="어학코스 교실 책상에 다과를 나누며 둘러앉은 여러 나라 친구들"
              width="990"
              height="1320"
              loading="lazy"
            />
          </figure>
          <figure>
            <img
              src={require("./어학코스-강의실.webp")}
              alt="독일어 인사말 Guten Morgen, liebe Klasse가 띄워진 어학코스 강의실"
              width="990"
              height="1320"
              loading="lazy"
            />
          </figure>
        </div>
      </>
    ),
  },
  {
    title: "일상생활",
    content: (
      <>
        <Question number={7}>
          현지 친구나 다른 나라 학생들과는 어떻게 친해지셨나요?
        </Question>
        <Answer>
          <p>
            튀빙겐 대학교에는 현지 학생과 교환학생을 연결해 주는 탄뎀 프로그램이 있어 신청하면 파트너를 배정받을 수 있습니다.
            저는 한국에서 교환학생을 한 경험이 있는 독일인 친구와 파트너가 되어 6개월 동안 자주 만나며 친하게 지냈습니다.
          </p>
          <p>
            또한 튀빙겐 대학교 한국학과에서 진행하는 AG 프로그램에도 참여했습니다.
            AG는 한국학과 신입생들에게 한국어를 가르치며 교류하는 프로그램입니다.
            저는 AG 파트너로 독일인 언니를 만나 서로 한국어와 독일어 공부를 도와주고, 함께 밥을 먹으며 즐거운 추억을 쌓았습니다.
            지금까지도 꾸준히 연락을 이어가고 있을 만큼 소중한 인연을 만들 수 있었습니다.
          </p>
        </Answer>

        <figure>
          <img
            src={require("./친구들과-호숫가.webp")}
            alt="넓은 호숫가 난간 앞에서 현지에서 사귄 친구들과 함께 웃으며 찍은 사진"
            width="1320"
            height="990"
            loading="lazy"
          />
        </figure>
        <figure className="interview-portrait">
          <img
            src={require("./현지-펍.webp")}
            alt="튀빙겐 현지 펍 바 테이블 위에 놓인 독일 맥주 병들"
            width="990"
            height="1320"
            loading="lazy"
          />
        </figure>

        <Question number={8}>
          가장 힘들었던 순간은 언제였고, 어떻게 극복하셨나요?
        </Question>
        <Answer>
          <p>
            독일에 도착한 후 첫 일주일이 가장 힘들었습니다.
            주변에 아는 사람이 아무도 없다 보니 도움을 요청하기도 어려웠고, 모든 것이 낯설어 무엇을 어디서부터 어떻게 해야 할지 눈앞이 깜깜했습니다.
          </p>
          <p>
            하지만 어학코스에 참여하면서 저와 비슷한 상황에 놓인 외국인 친구들과 새로운 한국인 친구들을 만날 수 있었습니다.
            서로 모르는 것을 알려주고 어려운 일이 있을 때 도와주면서 낯선 환경에 적응할 수 있었습니다.
            혼자였다면 더 힘들었을 순간들을 함께 이겨낼 수 있었다는 점에서 정말 고마운 경험으로 기억하고 있습니다.
          </p>
        </Answer>

        <Question number={9}>
          가장 기억에 남는 경험이나 여행지가 있다면 소개해 주세요.
        </Question>
        <Answer>
          <p>
            평소 스포츠 경기를 직접 관람하는 것을 정말 좋아하는데, 독일에서 다양한 종목의 경기를 직관했던 경험이 가장 기억에 남습니다.
          </p>
          <p>
            특히 분데스리가의 바이에른 뮌헨, 프라이부르크, 슈투트가르트 홈구장을 방문해 축구 경기를 관람하며 현장의 뜨거운 열기를 직접 느낄 수 있었습니다.
            또한 한국에서는 비교적 접하기 어려운 아이스하키와 핸드볼 경기까지 직관할 수 있어서 더욱 특별했습니다.
            평소 좋아하던 스포츠를 다양한 방식으로 즐길 수 있었다는 점에서 정말 값진 경험이었습니다.
          </p>
          <figure className="interview-portrait">
            <img
              src={require("./알리안츠-아레나.webp")}
              alt="바이에른 뮌헨 홈구장 알리안츠 아레나 관중석에서 내려다본 그라운드"
              width="990"
              height="1320"
              loading="lazy"
            />
          </figure>
          <p>
            가장 기억에 남는 여행지는 노르웨이 트롬쇠입니다. 평소 버킷리스트였던 오로라 보기를 이루었다는 점에서 정말 특별한 여행이었습니다.
            한겨울에 방문해 극야 현상도 경험할 수 있었고, 오로라 투어에 참여해 현지 가이드분께 설명을 들으며 오로라를 감상했던 순간은 평생 잊지 못할 것 같습니다.
            특히 노르웨이의 신선한 연어와 유제품도 정말 차원이 달랐어서 기억에 남습니다.
          </p>
          <p>
            사실 여행 과정이 순탄하지만은 않았습니다.
            공항으로 가는 기차가 당일날 갑자기 취소되고, 유럽 내에서만 비행기를 세 번이나 환승하는 등 추운 날씨 속에서 이동하는 것이 정말 쉽지 않았습니다.
            하지만 예상치 못한 어려움을 하나씩 해결해 나가는 과정 또한 여행의 일부였고, 오히려 그런 순간들이 있었기에 더욱 오래 기억에 남는 여행이 된 것 같습니다.
          </p>
        </Answer>
      </>
    ),
  },
  {
    title: "귀국 후 변화",
    content: (
      <>
        <Question number={10}>
          교환학생 생활을 통해 배우거나 느낀 점이 있나요?
        </Question>
        <Answer>
          <p>
            우선 낯선 환경에서도 스스로 해낼 수 있다는 자신감을 얻었습니다.
            처음에는 모든 것이 낯설고 어려웠지만, 다양한 국적의 친구들을 만나고 교류하면서 점차 새로운 환경에 적응할 수 있었습니다.
            특히 서로 다른 문화와 가치관을 가진 사람들을 이해하고 존중하는 태도를 배울 수 있었고, 이를 통해 세상을 바라보는 시야도 한층 넓어졌습니다.
            무엇보다 새로운 환경에 도전하는 것을 두려워하지 않게 되었다는 점이 가장 큰 변화라고 생각합니다.
          </p>
        </Answer>

        <Question number={11}>
          전공에 대한 생각이나 진로 계획에 변화가 있었나요?
        </Question>
        <Answer>
          <p>
            현지에서 직접 독일어를 배우고 일상에서 활용하는 과정에서 언어를 배우는 즐거움을 깨닫게 되었고, 꾸준히 독일어 실력을 발전시키고 싶다는 생각이 들었습니다.
            또한 다양한 국적의 사람들과 소통하는 경험을 통해 해외에서 생활하고 일하는 것에도 관심이 더욱 커졌습니다.
            이를 계기로 독일어를 활용할 수 있는 해외 취업이나 국제적인 환경에서 일하는 진로를 더 적극적으로 고민하게 되었습니다.
          </p>
        </Answer>
      </>
    ),
  },
  {
    title: "후배를 위한 조언",
    content: (
      <>
        <Question number={12}>
          어떤 학생에게 교환학생을 추천하고 싶으신지, 그리고 고민하는 후배들에게 해주고 싶은 말씀이 있나요?
        </Question>
        <Answer>
          <p>
            교환학생은 새로운 환경에 도전하고 싶거나, 다양한 문화와 사람들을 만나 보고 싶은 학생들에게 추천하고 싶습니다.
            특히 자유롭게 해외에서 생활하며 공부할 수 있는 기회는 대학생 때 누릴 수 있는 특별한 기회이기 때문에 꼭 한 번 경험해 보라고 말하고 싶습니다.
          </p>
          <p>
            교환학생을 고민하고 있는 후배들에게는 오래 망설이지 말고 용기를 내어 도전해 보라고 이야기하고 싶습니다.
            대학생이라는 시기에만 누릴 수 있는 소중한 기회인 만큼, 나중에 후회하기보다는 지금 도전해 보면 좋겠습니다.
            분명 그 경험은 앞으로의 삶에서도 평생 기억에 남을 소중하고 값진 자산이 될 것이라고 생각합니다.
          </p>
        </Answer>

        <figure>
          <img
            src={require("./튀빙겐-언덕.webp")}
            alt="가을 풍경이 내려다보이는 독일 언덕 잔디밭 위에서 점프하는 모습"
            width="1320"
            height="990"
            loading="lazy"
          />
        </figure>

        <Question number={13}>
          출국 전으로 돌아간다면 꼭 준비하고 싶은 것은 무엇인가요? (꿀팁)
        </Question>
        <Answer>
          <p>
            저는 입학허가서를 늦게 받아 비자를 발급받지 못한 상태로 독일에 출국했습니다.
            다행히 독일 현지에서 큰 문제 없이 비자를 발급받았지만, 독일은 일 처리 속도가 느리고 비자 인터뷰 일정, 비자 발급 날짜 등이 오래 걸릴 수 있어 마음고생을 할 수도 있습니다.
            따라서 가능하다면 한국에서 미리 비자를 발급받고 출국하는 것을 추천합니다.
          </p>
          <p>
            또한 독일어와 영어 회화 공부를 충분히 하고 가는 것을 추천합니다.
            비행기가 착륙하는 순간부터 모든 것이 실전이기 때문입니다.
            완벽하게 구사할 필요는 없지만, 기본적인 의사소통이 가능할 정도로 준비해 간다면 현지 생활에 훨씬 수월하게 적응할 수 있을 것입니다.
          </p>
        </Answer>

        <figure>
          <img
            src={require("./크리스마스-마켓.webp")}
            alt="불빛으로 가득한 독일 도시 광장의 크리스마스 마켓 야경"
            width="1320"
            height="743"
            loading="lazy"
          />
        </figure>
      </>
    ),
  },
];

export default function Interview() {
  useEffect(() => {
    const id = window.location.hash.slice(1);
    if (/^[sq]\d+$/.test(id) || id === "topics") {
      document.getElementById(id)?.scrollIntoView({ behavior: "instant" });
    }
  }, []);

  return (
    <main lang="ko">
      <header className="interview-cover">
        <div className="interview-cover-inner">
          <div className="interview-intro">
            <Link to="/exchange" lang="de">Erfahrungsberichte</Link>
            <h1>{jangInterview.title}</h1>
            <span>{jangInterview.byline}</span>
          </div>
          <img
            src={require("./표지.webp")}
            alt="맑은 하늘 아래 알록달록한 건물이 늘어선 독일 튀빙겐 네카어강변 풍경"
            width="810"
            height="506"
          />
        </div>
      </header>

      <article className="article-body interview-body">
        <nav aria-label="인터뷰 목차">
          <details id="topics">
            <summary>인터뷰 목차</summary>
            <ol>
              {sections.map(({ title }, index) => (
                <li key={title}><a href={`#s${index + 1}`}>{title}</a></li>
              ))}
            </ol>
          </details>
        </nav>

        {sections.map(({ title, content }, index) => (
          <section key={title}>
            <h2 id={`s${index + 1}`}><span>0{index + 1}.</span> {title}</h2>
            {content}
          </section>
        ))}

        <aside className="interview-credits" aria-label="인터뷰 참여자 및 관련 링크">
          <p>
            <strong>인터뷰어</strong> 충남대학교 독어독문학과 25학번 이지민, 25학번 안희원
          </p>
          <p>
            <strong>인터뷰이</strong> 충남대학교 독어독문학과 24학번 장채홍 선배님
          </p>
          <p className="interview-credits-link">
            <a href="https://cnuint.cnu.ac.kr/cnuint/index.do" target="_blank" rel="noopener noreferrer">
              충남대학교 국제교류본부 바로가기 →
            </a>
          </p>
        </aside>

        <nav className="interview-end" aria-label="인터뷰 탐색">
          <Link to="/exchange">← 인터뷰 목록</Link>
          <ShareButton />
          <a href="#topics">목차로 ↑</a>
        </nav>
      </article>
    </main>
  );
}
