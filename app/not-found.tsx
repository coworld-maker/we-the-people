import type { Metadata } from 'next'
import DashboardLayout from './(dashboard)/layout'
import NotFound from './(dashboard)/not-found'

// Unmatched URLs outside the (dashboard) group ("/foo") used to get Next's
// bare default 404: no header, no navigation, no way back. Show the same page
// as a missing bill, inside the normal site chrome.
export const metadata: Metadata = {
  title: 'Page not found',
  robots: { index: false },
}

export default function RootNotFound() {
  return (
    <DashboardLayout>
      <NotFound />
    </DashboardLayout>
  )
}
