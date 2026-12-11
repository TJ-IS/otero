import { useEffect, useId, useState } from 'react';
import { useTranslation } from 'react-i18next';
import Alert from '@mui/material/Alert';
import Button from '@mui/material/Button';
import Dialog from '@mui/material/Dialog';
import DialogActions from '@mui/material/DialogActions';
import DialogContent from '@mui/material/DialogContent';
import DialogTitle from '@mui/material/DialogTitle';
import MenuItem from '@mui/material/MenuItem';
import Stack from '@mui/material/Stack';
import TextField from '@mui/material/TextField';
import { BookPlus, FolderOpen } from 'lucide-react';
import { api } from '@/api/client';
import { useAuth } from '@/contexts/AuthContext';
import { useAsync } from '@/hooks/useAsync';
import { AIS_BASKET_JOURNALS, ITEM_TYPE_LABELS } from '@/lib/items';

export function LibraryWorkbench({ filter, onFilterChange, onItemCreated }) {
  const { t } = useTranslation('library');
  const { canEdit } = useAuth();
  const [panel, setPanel] = useState(null);
  const [itemType, setItemType] = useState('journalArticle');
  const [selected, setSelected] = useState('');
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState(null);
  const dialogTitle = useId();
  const [confirmDelete, setConfirmDelete] = useState(false);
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
      setMessage({ severity: 'error', text: error.message });
    } finally {
      setPending(false);
    }
  }

  function createItem(event) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const itemType = form.get('type');
    const fields = Object.fromEntries(
      ['title', 'publicationTitle', 'DOI', 'date']
        .map((key) => [key, form.get(key)?.trim()])
        .filter(([, value]) => value),
    );
    if (!fields.title) {
      setMessage({ severity: 'error', text: t('workbench.titleRequired') });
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
      setMessage({ severity: 'success', text: t('workbench.createdCollection') });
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
      setMessage({ severity: 'success', text: t('workbench.deletedCollection') });
    });
  const collectionLabel = collections?.find(({ key }) => key === selected)?.name;
  const collectionValid = Boolean(selected && collectionLabel);

  return (
    <>
      <Button
        size="small"
        variant="outlined"
        onClick={() => show('collections')}
        startIcon={<FolderOpen size={16} />}
      >
        {t('workbench.collections')}
      </Button>
      {canEdit && (
        <Button
          size="small"
          variant="outlined"
          onClick={() => show('new')}
          startIcon={<BookPlus size={16} />}
        >
          {t('workbench.newItem')}
        </Button>
      )}
      <Dialog
        fullWidth
        maxWidth="sm"
        open={Boolean(panel)}
        onClose={() => {
          if (!pending) {
            setPanel(null);
            setConfirmDelete(false);
          }
        }}
        aria-labelledby={dialogTitle}
      >
        <DialogTitle id={dialogTitle}>
          {t(showCollections ? 'workbench.collections' : 'workbench.newItem')}
        </DialogTitle>
        {showCollections ? (
          <>
            <DialogContent dividers>
              <Stack spacing={2}>
                {error && <Alert severity="error">{error.message}</Alert>}
                {message && <Alert severity={message.severity}>{message.text}</Alert>}
                <TextField
                  select
                  size="small"
                  label={t('workbench.collection')}
                  value={collectionValid ? selected : ''}
                  onChange={(event) => {
                    setSelected(event.target.value);
                    setConfirmDelete(false);
                  }}
                  disabled={loading || pending}
                >
                  <MenuItem value="">{t('workbench.allCollections')}</MenuItem>
                  {collections?.map(({ key, name }) => (
                    <MenuItem key={key} value={key}>
                      {name}
                    </MenuItem>
                  ))}
                </TextField>
                {canEdit && (
                  <Stack spacing={1.5} component="form" onSubmit={createCollection}>
                    <TextField
                      size="small"
                      name="name"
                      label={t('workbench.collectionName')}
                      required
                      disabled={pending}
                    />
                    <Button variant="outlined" type="submit" disabled={pending}>
                      {t(collectionValid ? 'workbench.createNested' : 'workbench.createCollection')}
                    </Button>
                  </Stack>
                )}
                {canEdit &&
                  collectionValid &&
                  (confirmDelete ? (
                    <Alert
                      severity="warning"
                      action={
                        <Button
                          onClick={() => {
                            setConfirmDelete(false);
                            deleteCollection();
                          }}
                          color="error"
                          disabled={pending}
                        >
                          {t('workbench.delete')}
                        </Button>
                      }
                    >
                      {t('workbench.confirmDelete', { name: collectionLabel })}
                    </Alert>
                  ) : (
                    <Button color="error" disabled={pending} onClick={() => setConfirmDelete(true)}>
                      {t('workbench.delete')}
                    </Button>
                  ))}
              </Stack>
            </DialogContent>
            <DialogActions>
              <Button onClick={() => setPanel(null)} disabled={pending}>
                {t('workbench.close')}
              </Button>
              <Button variant="contained" onClick={pickCollection} disabled={pending || loading}>
                {t('workbench.showItems')}
              </Button>
            </DialogActions>
          </>
        ) : (
          <form onSubmit={createItem}>
            <DialogContent dividers>
              <Stack spacing={2}>
                {message && <Alert severity={message.severity}>{message.text}</Alert>}
                <TextField
                  name="title"
                  label={t('table.title')}
                  required
                  autoFocus
                  disabled={pending}
                />
                <TextField
                  select
                  name="type"
                  label={t('table.type')}
                  value={itemType}
                  onChange={(event) => setItemType(event.target.value)}
                  disabled={pending}
                >
                  {['journalArticle', 'document'].map((type) => (
                    <MenuItem key={type} value={type}>
                      {ITEM_TYPE_LABELS[type]}
                    </MenuItem>
                  ))}
                </TextField>
                {itemType === 'journalArticle' && (
                  <TextField
                    select
                    name="publicationTitle"
                    label={t('workbench.journal')}
                    defaultValue=""
                    disabled={pending}
                  >
                    <MenuItem value="">{t('workbench.noJournal')}</MenuItem>
                    {AIS_BASKET_JOURNALS.map((journal) => (
                      <MenuItem key={journal} value={journal}>
                        {journal}
                      </MenuItem>
                    ))}
                  </TextField>
                )}
                <TextField name="DOI" label="DOI" disabled={pending} />
                <TextField name="date" label={t('workbench.date')} disabled={pending} />
              </Stack>
            </DialogContent>
            <DialogActions>
              <Button onClick={() => setPanel(null)} disabled={pending}>
                {t('workbench.close')}
              </Button>
              <Button variant="contained" type="submit" disabled={pending}>
                {t('workbench.save')}
              </Button>
            </DialogActions>
          </form>
        )}
      </Dialog>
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
  async function add(event) {
    event.preventDefault();
    if (!collection) return;
    setPending(true);
    try {
      await api.addItemToCollection(collection, itemKey);
      setMessage({ severity: 'success', text: t('workbench.addedToCollection') });
    } catch (error) {
      setMessage({ severity: 'error', text: error.message });
    } finally {
      setPending(false);
    }
  }
  return (
    <div className="w-full">
      <Button size="small" onClick={() => setOpen((value) => !value)} aria-expanded={open}>
        {t('workbench.addSelected')}
      </Button>
      {open && (
        <Stack spacing={1} component="form" onSubmit={add}>
          {(message || error) && (
            <Alert severity={message?.severity || 'error'}>{message?.text || error.message}</Alert>
          )}
          {!loading && !error && (!data || !data.length) && (
            <Alert severity="info">{t('workbench.noCollections')}</Alert>
          )}
          <TextField
            size="small"
            select
            label={t('workbench.collection')}
            value={collection}
            onChange={(event) => {
              setCollection(event.target.value);
              setMessage(null);
            }}
            disabled={loading || pending || !data?.length}
            slotProps={{ select: { native: true }, inputLabel: { shrink: true } }}
          >
            <option value="">{t('workbench.chooseCollection')}</option>
            {data?.map(({ key, name }) => (
              <option key={key} value={key}>
                {name}
              </option>
            ))}
          </TextField>
          <Button type="submit" variant="outlined" size="small" disabled={!collection || pending}>
            {t('workbench.add')}
          </Button>
        </Stack>
      )}
    </div>
  );
}
