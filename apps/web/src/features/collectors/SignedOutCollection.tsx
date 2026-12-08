import { useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router';
import { SignedOutPanel } from '../auth/AccountGate';
import { CollectorSearch } from './CollectorSearch';

/**
 * The Collection tab signed out. A shared link to someone's shelves (`?collector=<name>`) opens
 * them over the panel: public collections need no account.
 */
export default function SignedOutCollection() {
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const [open, setOpen] = useState(params.has('collector'));
  return (
    <>
      <SignedOutPanel title="Collection" line="Sign in to see your collection." />
      <CollectorSearch
        open={open}
        onClose={() => {
          setOpen(false);
          navigate('/packs', { replace: true });
        }}
      />
    </>
  );
}
