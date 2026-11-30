'use client';

import React, { useState } from 'react';

import { useTranslation } from '@/hooks/useTranslation';
import Dialog from '@/components/Dialog';
import TextButton from '@/components/TextButton';
import TextEditor from '@/components/TextEditor';

interface ParaNoteDialogProps {
  value: string;
  /** The highlighted text this 按语 belongs to, shown as a quote line. */
  quote?: string;
  onSave: (content: string) => void;
  onCancel: () => void;
  /** Absent for a new note; a note that already exists can be deleted. */
  onDelete?: () => void;
}

/**
 * The 按语 editor. Deliberately its own dialog rather than the note editor the
 * Annotate action opens: a 按语 is separate data (BookConfig.paranotes), saved
 * on its own and never written into a highlight's note.
 */
const ParaNoteDialog: React.FC<ParaNoteDialogProps> = ({
  value,
  quote,
  onSave,
  onCancel,
  onDelete,
}) => {
  const _ = useTranslation();
  const [draft, setDraft] = useState(value);

  return (
    <Dialog
      isOpen
      title={_('Para Note')}
      header={<></>}
      // Rests on the keyboard: an editor anchored to the selection would sit
      // under it, and this needs room for a few lines plus the action row.
      snapHeight={0.45}
      aboveKeyboard
      dismissible
      contentClassName='px-0! mt-0! flex-1 min-h-0'
      onClose={onCancel}
    >
      <div className='flex h-full min-h-0 flex-col gap-2 px-4 pb-4'>
        {quote ? (
          <blockquote className='line-clamp-2 shrink-0 border-l-2 border-base-content/30 pl-2 text-sm opacity-60'>
            {quote}
          </blockquote>
        ) : null}
        <TextEditor
          value={draft}
          onChange={setDraft}
          onSave={() => onSave(draft)}
          onEscape={onCancel}
          className='min-h-0 flex-1 overflow-y-auto'
          placeholder={_('Write a note to print at the end of this paragraph')}
          autoResize={false}
          spellCheck={false}
          autoFocus
        />
        <div className='flex shrink-0 items-center justify-between gap-3'>
          {onDelete ? <TextButton onClick={onDelete}>{_('Delete')}</TextButton> : <span />}
          <div className='flex gap-3'>
            <TextButton onClick={onCancel}>{_('Cancel')}</TextButton>
            <TextButton onClick={() => onSave(draft)}>{_('Save')}</TextButton>
          </div>
        </div>
      </div>
    </Dialog>
  );
};

export default ParaNoteDialog;
