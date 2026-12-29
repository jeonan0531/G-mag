export default function Footer() {
  return (
    <footer className="border-top">
      <div className="container px-4 px-lg-5">
        <div className="row gx-4 gx-lg-5 justify-content-center">
          <div className="col-md-10 col-lg-8 col-xl-7">
            <div className="text-center mb-3">
              <a
                href="https://www.instagram.com/gmag_mag/"
                target="_blank"
                rel="noopener noreferrer"
                aria-label="젊은 매거진 인스타그램"
              >
                <span className="fa-stack fa-lg" aria-hidden="true">
                  <i className="fas fa-circle fa-stack-2x" />
                  <i className="fab fa-instagram fa-stack-1x fa-inverse" />
                </span>
              </a>
            </div>
            <div className="small text-center text-muted fst-italic">
              Copyright &copy; German Magazine
            </div>
          </div>
        </div>
      </div>
    </footer>
  );
}
