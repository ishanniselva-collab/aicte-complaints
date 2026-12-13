import { Link } from 'react-router-dom';

export default function GovFooter() {
  return (
    <footer className="mt-8 border-t-4 border-gov-blue bg-gov-navy text-white/80">
      <div className="gov-container grid gap-6 py-6 text-xs sm:grid-cols-3">
        <div>
          <p className="mb-2 text-sm font-semibold text-white">AICTE Case Monitoring Portal</p>
          <p>All India Council for Technical Education</p>
          <p>Ministry of Education, Government of India</p>
        </div>
        <div>
          <p className="mb-2 text-sm font-semibold text-white">Quick links</p>
          <ul className="space-y-1">
            <li><Link to="/complaints" className="text-white/80 hover:text-white">Case register</Link></li>
            <li><Link to="/reports" className="text-white/80 hover:text-white">Reports &amp; analytics</Link></li>
            <li><Link to="/coordination" className="text-white/80 hover:text-white">Bureau coordination</Link></li>
          </ul>
        </div>
        <div>
          <p className="mb-2 text-sm font-semibold text-white">Accessibility</p>
          <p>Use the A- / A / A+ controls in the header to change text size. All pages are keyboard navigable and use labelled form fields.</p>
        </div>
      </div>
      <div className="border-t border-white/15">
        <div className="gov-container flex flex-wrap items-center justify-between gap-2 py-3 text-[11px]">
          <p>Content owned by AICTE. For official use only.</p>
          <p>Portal version 2.0 · Case data is live from the case register</p>
        </div>
      </div>
    </footer>
  );
}
