'use client';

import { useScope } from './scope-provider';
import { Notice } from '@/components/glass/data';
import { Action, PanelDialog, GlassInput, OptionsMenu } from '@/components/glass/actions';
import { GlassSelect } from '@/components/liquid-glass/glass-select';
import { GlassDialog, GlassDialogTitle } from '@/components/liquid-glass/glass-dialog';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { BookPlus, Plus, Upload } from 'lucide-react';
import { api } from '@/api/client';
import { useAuth } from '@/contexts/AuthContext';

export function LibraryWorkbench({ onItemCreated, onImport }) {
  const { t } = useTranslation('library');
  const { canEdit } = useAuth();
  const [panel, setPanel] = useState(null);
  const [itemType, setItemType] = useState('journalArticle');
  const { journals } = useScope();
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState(null);
  useEffect(() => {
    if (!canEdit && panel === 'new') setPanel(null);
  }, [canEdit, panel]);

  function show(next) {
    setPanel(next);
    setItemType('journalArticle');

    setMessage(null);
  }

  async function perform(action) {
    setPending(true);
    setMessage(null);
    try {
      await action();
    } catch (error) {
      setMessage({ tone: 'error', text: error.message });
    } finally {
      setPending(false);
    }
  }

  function createItem(event) {
    event.preventDefault();
    if (!canEdit || pending) return;
    const form = new FormData(event.currentTarget);
    const fields = Object.fromEntries(
      ['title', 'publicationTitle', 'DOI', 'date']
        .map((key) => [key, form.get(key)?.trim()])
        .filter(([, value]) => value),
    );
    if (!fields.title) {
      setMessage({ tone: 'error', text: t('workbench.titleRequired') });
      return;
    }
    perform(async () => {
      const item = await api.createItem({ itemType, fields });
      setPanel(null);
      onItemCreated(item);
    });
  }

  return (
    <>
      {canEdit && (
        <OptionsMenu
          label={t('common:add')}
          icon={<Plus />}
          items={[
            { label: t('importPdf'), icon: <Upload />, onSelect: onImport },
            { label: t('workbench.newItem'), icon: <BookPlus />, onSelect: () => show('new') },
          ]}
        />
      )}
      <GlassDialog
        open={Boolean(panel)}
        onOpenChange={(open) => {
          if (!open && !pending) {
            setPanel(null);
          }
        }}
      >
        <PanelDialog className="max-w-xl">
          <header className="dialog-heading">
            <GlassDialogTitle>{t('workbench.newItem')}</GlassDialogTitle>
          </header>
          <form className="form-stack" onSubmit={createItem}>
            {message ? <Notice tone={message.tone}>{message.text}</Notice> : null}
            <div className="form-field">
              <label htmlFor="new-item-title">{t('table.title')}</label>
              <GlassInput
                size="lg"
                clearable={false}
                id="new-item-title"
                name="title"
                required
                autoFocus
                disabled={pending}
              />
            </div>
            <div className="form-field">
              <label>{t('table.type')}</label>
              <GlassSelect
                className="picker"
                name="type"
                options={['journalArticle', 'document'].map((type) => ({
                  value: type,
                  label: t(`item:type.${type}`, { defaultValue: type }),
                }))}
                value={itemType}
                onValueChange={setItemType}
                disabled={pending}
                label={t('table.type')}
              />
            </div>
            {itemType === 'journalArticle' ? (
              <div className="form-field">
                <label>{t('workbench.journal')}</label>
                <GlassSelect
                  className="picker"
                  name="publicationTitle"
                  options={[
                    { value: '', label: t('workbench.noJournal') },
                    ...journals.map(({ name: journal }) => ({
                      value: journal,
                      label: journal,
                    })),
                  ]}
                  defaultValue=""
                  disabled={pending}
                  label={t('workbench.journal')}
                />
              </div>
            ) : null}
            <div className="form-field">
              <label htmlFor="new-item-doi">DOI</label>
              <GlassInput
                size="lg"
                clearable={false}
                id="new-item-doi"
                name="DOI"
                disabled={pending}
              />
            </div>
            <div className="form-field">
              <label htmlFor="new-item-date">{t('workbench.date')}</label>
              <GlassInput
                size="lg"
                clearable={false}
                id="new-item-date"
                name="date"
                disabled={pending}
              />
            </div>
            <div className="dialog-footer">
              <Action onClick={() => setPanel(null)} disabled={pending}>
                {t('workbench.close')}
              </Action>
              <Action primary type="submit" loading={pending}>
                {t('workbench.save')}
              </Action>
            </div>
          </form>
        </PanelDialog>
      </GlassDialog>
    </>
  );
}
