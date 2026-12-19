package httpapi

import (
	"github.com/go-chi/chi/v5"
)

// registerWorkbenchRoutes installs the native legacy/workbench API.
func (s *Server) registerWorkbenchRoutes(r chi.Router) {
	r.Route("/api/items", func(r chi.Router) {
		r.Get("/", s.getInternalItems)
		r.Post("/", s.createInternalItem)
		r.Get("/export", s.exportInternalItems)
		r.Get("/keys", s.getInternalItemKeys)
		r.Get("/{key}/export", s.exportInternalItem)
		r.Post("/{key}/crossref", s.postItemCrossref)
		r.Post("/{key}/extract", s.postItemExtract)
		r.Post("/{key}/extract/apply", s.postItemExtractApply)
		r.Post("/{key}/calibrate", s.postItemCalibrate)
		r.Get("/{key}/attachments", s.getInternalItemAttachments)
		r.Get("/{key}/pdf-url", s.getInternalItemPDFURL)
		r.Get("/{key}/fulltext", s.getInternalFullText)
		r.Get("/{key}/fulltext/structure", s.getInternalFullTextStructure)
		r.Post("/{key}/fulltext/parse", s.parseInternalFullText)
		r.Delete("/{key}/fulltext", s.deleteInternalFullText)
		r.Get("/{key}", s.getInternalItem)
		r.Patch("/{key}", s.updateInternalItem)
		r.Delete("/{key}", s.deleteInternalItem)
	})

	r.Route("/api/collections", func(r chi.Router) {
		r.Get("/", s.listCollections)
		r.Post("/", s.createCollection)
		r.Get("/{key}", s.getCollection)
		r.Delete("/{key}", s.deleteCollection)
		r.Post("/{key}/items", s.addCollectionItem)
	})

	r.Post("/api/extract/batch", s.postExtractBatch)
	r.Post("/api/import/pdf", s.postImportPDF)

	r.Route("/api/stats", func(r chi.Router) {
		r.Get("/overview", s.getInternalStatsOverview)
		r.Get("/doi-coverage", s.getDoiCoverage)
		r.Get("/doi-coverage/breakdown", s.getDoiCoverage)
		r.Get("/doi-coverage/missing", s.getDoiCoverage)
		r.Get("/item-types", s.getInternalStatsItemTypes)
		r.Get("/years", s.getPublicationYears)
		r.Get("/journals", s.getStatsJournals)
		r.Get("/fulltext", s.getStatsFullText)
		r.Get("/ingestion", s.getStatsIngestion)
	})

	r.Route("/api/authors", func(r chi.Router) {
		r.Get("/graph", s.getAuthorGraph)
		r.Get("/analytics", s.getAuthorAnalytics)
		r.Get("/{id}", s.getInternalAuthor)
	})

	r.Route("/api/merkle", func(r chi.Router) {
		r.Get("/root", s.getMerkleRoot)
		r.Get("/exists", s.getMerkleExists)
		r.Post("/verify", s.verifyMerkleProof)
		r.Post("/rebuild", s.rebuildMerkle)
	})

	r.Route("/api/fulltext", func(r chi.Router) {
		r.Get("/pending", s.getFullTextPending)
		r.Post("/parse-batch", s.enqueueFullTextBatch)
		r.Post("/retry-failed", s.retryFailedFullText)
	})

	r.Post("/api/activity/client", s.postClientActivity)
}
