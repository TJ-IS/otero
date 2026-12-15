'use client';

import { overlayGlass } from '@/components/glass/materials';
import { Notice } from '@/components/glass/data';
import {
  GlassPopover,
  GlassPopoverContent,
  GlassPopoverTitle,
  GlassPopoverTrigger,
} from '@/components/liquid-glass/glass-popover';
import { Action, PanelDialog, GlassInput, OptionsMenu } from '@/components/glass/actions';
import { GlassSelect } from '@/components/liquid-glass/glass-select';
import {
  GlassDialog,
  GlassDialogContent,
  GlassDialogClose,
  GlassDialogTitle,
  GlassDialogFooter,
} from '@/components/liquid-glass/glass-dialog';
import { useEffect, useId, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { BookPlus, FolderOpen, FolderPlus, Plus, Upload } from 'lucide-react';
import { api } from '@/api/client';
import { useAuth } from '@/contexts/AuthContext';
import { useAsync } from '@/hooks/useAsync';
import { AIS_BASKET_JOURNALS, ITEM_TYPE_LABELS } from '@/lib/items';

export function LibraryWorkbench({ filter, onFilterChange, onItemCreated, onImport }) {
  const { t } = useTranslation('library');
  const { canEdit } = useAuth();
  const [panel, setPanel] = useState(null);
  const [itemType, setItemType] = useState('journalArticle');
  const [selected, setSelected] = useState('');
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const collectionNameId = useId();
  const showCollections = panel === 'collections';
  const {
    data: collections,
    error,
    loading,
    refresh,
  } = useAsync(
    (signal) => (showCollections ? api.listCollections({ signal }) : Promise.resolve(null)),
    [showCollections, canEdit],
  );

  useEffect(() => {
    if (!canEdit && panel === 'new') setPanel(null);
  }, [canEdit, panel]);

  function show(next) {
    setPanel(next);
    setItemType('journalArticle');
    setConfirmDelete(false);
    setSelected(filter?.collection || '');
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

  function createCollection(event) {
    event.preventDefault();
    const values = new FormData(event.currentTarget);
    const name = String(values.get('name') || '').trim();
    if (!name) return;
    perform(async () => {
      const collection = await api.createCollection({ name, parentKey: selected || undefined });
      setSelected(collection.key);
      refresh();
      setMessage({ tone: 'success', text: t('workbench.createdCollection') });
    });
  }

  const pickCollection = () => {
    onFilterChange({ collection: selected || null, journal: null });
    setPanel(null);
  };

  const deleteCollection = () =>
    perform(async () => {
      await api.deleteCollection(selected);
      if (filter?.collection === selected) onFilterChange({ collection: null });
      setSelected('');
      refresh();
      setMessage({ tone: 'success', text: t('workbench.deletedCollection') });
    });

  const collectionLabel = collections?.find(({ key }) => key === selected)?.name;
  const collectionValid = Boolean(selected && collectionLabel);
  const collectionItems = [
    { value: '', label: t('workbench.allCollections') },
    ...(collections || []).map(({ key, name }) => ({ value: key, label: name })),
  ];

  return (
    <>
      <Action compact title={t('workbench.collections')} onClick={() => show('collections')}>
        <FolderOpen />
      </Action>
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
            setConfirmDelete(false);
          }
        }}
      >
        <PanelDialog className="max-w-xl">
          <header className="dialog-heading">
            <GlassDialogTitle>
              {t(showCollections ? 'workbench.collections' : 'workbench.newItem')}
            </GlassDialogTitle>
          </header>
          {showCollections ? (
            <>
              <div className="form-stack">
                {error ? <Notice tone="error">{error.message}</Notice> : null}
                {message ? <Notice tone={message.tone}>{message.text}</Notice> : null}
                <div className="form-field">
                  <label>{t('workbench.collection')}</label>
                  <GlassSelect
                    className="picker"
                    options={collectionItems}
                    value={selected}
                    onValueChange={(value) => {
                      setSelected(value);
                      setConfirmDelete(false);
                    }}
                    disabled={loading || pending}
                    label={t('workbench.collection')}
                  />
                </div>
                {canEdit ? (
                  <form className="form-inline" onSubmit={createCollection}>
                    <div className="form-field">
                      <label htmlFor={collectionNameId}>{t('workbench.collectionName')}</label>
                      <GlassInput
                        clearable={false}
                        id={collectionNameId}
                        name="name"
                        required
                        disabled={pending}
                      />
                    </div>
                    <Action primary type="submit" disabled={pending}>
                      {t(collectionValid ? 'workbench.createNested' : 'workbench.createCollection')}
                    </Action>
                  </form>
                ) : null}
                {canEdit && collectionValid ? (
                  <div>
                    <GlassDialog alert open={confirmDelete} onOpenChange={setConfirmDelete}>
                      <GlassDialogContent {...overlayGlass}>
                        <GlassDialogTitle>
                          {t('workbench.confirmDelete', { name: collectionLabel })}
                        </GlassDialogTitle>
                        <GlassDialogFooter>
                          <GlassDialogClose>{t('common:cancel')}</GlassDialogClose>
                          <GlassDialogClose variant="destructive" onClick={deleteCollection}>
                            {t('workbench.delete')}
                          </GlassDialogClose>
                        </GlassDialogFooter>
                      </GlassDialogContent>
                    </GlassDialog>
                    <Action
                      danger
                      size="sm"
                      disabled={pending}
                      onClick={() => setConfirmDelete(true)}
                    >
                      {t('workbench.delete')}
                    </Action>
                  </div>
                ) : null}
              </div>
              <div className="dialog-footer">
                <Action onClick={() => setPanel(null)} disabled={pending}>
                  {t('workbench.close')}
                </Action>
                <Action primary onClick={pickCollection} disabled={pending || loading}>
                  {t('workbench.showItems')}
                </Action>
              </div>
            </>
          ) : (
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
                    label: ITEM_TYPE_LABELS[type],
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
                      ...AIS_BASKET_JOURNALS.map((journal) => ({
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
          )}
        </PanelDialog>
      </GlassDialog>
    </>
  );
}

export function CollectionAdder({ itemKey }) {
  const { t } = useTranslation('library');
  const [open, setOpen] = useState(false);
  const [collection, setCollection] = useState('');
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState(null);
  const { data, loading, error } = useAsync(
    (signal) => (open ? api.listCollections({ signal }) : Promise.resolve(null)),
    [open],
  );
  const valid = !loading && !error && data?.some(({ key }) => key === collection);

  async function add(event) {
    event.preventDefault();
    if (!valid || pending) return;
    setPending(true);
    setMessage(null);
    try {
      await api.addItemToCollection(collection, itemKey);
      setMessage({ tone: 'success', text: t('workbench.addedToCollection') });
    } catch (error) {
      setMessage({ tone: 'error', text: error.message });
    } finally {
      setPending(false);
    }
  }

  const items = [
    { value: '', label: t('workbench.chooseCollection') },
    ...(data || []).map(({ key, name }) => ({ value: key, label: name })),
  ];

  return (
    <GlassPopover
      open={open}
      tempo="quick"
      onOpenChange={(next) => {
        if (pending) return;
        setOpen(next);
        if (next) setMessage(null);
      }}
    >
      <GlassPopoverTrigger
        className="collection-adder"
        aria-label={t('workbench.addSelected')}
        title={t('workbench.addSelected')}
      >
        <FolderPlus />
      </GlassPopoverTrigger>
      <GlassPopoverContent className="collection-popup" align="start" over="edge" sideOffset={8}>
        <GlassPopoverTitle>{t('workbench.addSelected')}</GlassPopoverTitle>
        <form className="collection-form" onSubmit={add}>
          {message || error ? (
            <Notice tone={message?.tone || 'error'}>{message?.text || error.message}</Notice>
          ) : null}
          {!loading && !error && (!data || !data.length) ? (
            <Notice tone="info">{t('workbench.noCollections')}</Notice>
          ) : null}
          <GlassSelect
            className="picker"
            options={items}
            value={valid ? collection : ''}
            onValueChange={(value) => {
              setCollection(value);
              setMessage(null);
            }}
            disabled={loading || pending || !data?.length}
            label={t('workbench.collection')}
          />
          <Action primary type="submit" size="lg" disabled={!valid} loading={pending}>
            {t('workbench.add')}
          </Action>
        </form>
      </GlassPopoverContent>
    </GlassPopover>
  );
}
