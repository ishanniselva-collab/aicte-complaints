import { useState } from 'react';
import Modal from './Modal';
import Button from './Button';

export default function ConfirmDialog({
  open, onClose, onConfirm, title, message, confirmLabel = 'Confirm', withNote, notePlaceholder, danger,
}) {
  const [note, setNote] = useState('');
  return (
    <Modal
      open={open}
      onClose={onClose}
      title={title}
      footer={(
        <>
          <Button variant="ghost" onClick={onClose}>Cancel</Button>
          <Button variant={danger ? 'danger' : 'primary'} onClick={() => { onConfirm(note); setNote(''); }}>
            {confirmLabel}
          </Button>
        </>
      )}
    >
      <p className="text-sm text-gov-ink">{message}</p>
      {withNote && (
        <textarea
          value={note}
          onChange={(e) => setNote(e.target.value)}
          placeholder={notePlaceholder || 'Remarks'}
          rows={3}
          className="mt-3 w-full rounded-btn border border-gov-line px-3 py-2 text-sm focus:border-gov-blue focus:outline-none focus:ring-1 focus:ring-gov-blue"
        />
      )}
    </Modal>
  );
}
