import defaultImage from "../assets/배경.png";
export default function Title(props) {
  const { image, backgroundUrl } = props;
  const { heading = "post-heading" } = props;
  const { subheading = "subheading" } = props;
  const source = backgroundUrl || (image ? require(`${image}배경.png`) : defaultImage);
  const backgroundImage = `url(${JSON.stringify(source)})`;
  return (
    <header className={`masthead ${props.className || ""}`} style={{ backgroundImage }}>
      <div className="container position-relative px-4 px-lg-5">
        <div className="row gx-4 gx-lg-5 justify-content-center">
          <div className="col-md-10 col-lg-8 col-xl-7">
            <div className={heading}>
              <h1>{props.title}</h1>
              <span className={subheading}>{props.subtitle}</span>
            </div>
          </div>
        </div>
      </div>
    </header>
  );
}
