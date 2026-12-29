import { Outlet } from "react-router-dom";
import Header from "./Header";
import ScrollToTopButton from "../components/ScrollToTopButton";
import Footer from "./Footer";
import AnalyticsTracker from "../components/AnalyticsTracker";
import ScrollToTop from "./ScrollToTop";
export default function RootLayout() {
  return (
    <>
      <AnalyticsTracker />
      <ScrollToTop />
      <Header />
      <Outlet />
      <Footer />
      <ScrollToTopButton />
    </>
  );
}
