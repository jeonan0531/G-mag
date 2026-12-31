// Wide centred frame for card pages. Articles keep their own narrow text column.
export default function Container({ children }) {
  return (
    <div className="page-frame">
      <div className="row gx-4">{children}</div>
    </div>
  );
}
