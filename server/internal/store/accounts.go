package store

import (
	"context"
	"errors"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"
)

// Account stores the authenticated address and access role.
type Account struct {
	AccountID   int     `json:"accountID"`
	Address     string  `json:"address"`
	Role        string  `json:"role"`
	CreatedAt   *string `json:"createdAt"`
	LastLoginAt *string `json:"lastLoginAt"`
	CanEdit     bool    `json:"canEdit"`
	Bootstrap   bool    `json:"bootstrap"`
}

// EnsureAccount ports ensureAccount(): get-or-create, and bootstrap wallets are
// always promoted to admin.
//
// Bootstrap membership is supplied by the caller (it comes from config, not the
// database) so this method never needs to read the environment.
func (s *Store) EnsureAccount(ctx context.Context, address string, bootstrap bool) (*Account, error) {
	existing, err := s.accountByAddress(ctx, address)
	if err != nil {
		return nil, err
	}
	if existing != nil {
		if bootstrap && existing.Role != "admin" {
			return s.updateRole(ctx, existing.AccountID, "admin")
		}
		return existing, nil
	}

	role := "user"
	if bootstrap {
		role = "admin"
	}
	const q = `INSERT INTO accounts (address, role, "createdAt")
     VALUES ($1, $2, $3)
     ON CONFLICT (address) DO UPDATE SET address = EXCLUDED.address
     RETURNING *`
	row := s.pool.QueryRow(ctx, q, address, role, nowUTC())
	return scanAccount(row)
}

// RecordLogin ports recordLogin(): ensure the account then stamp lastLoginAt.
func (s *Store) RecordLogin(ctx context.Context, address string, bootstrap bool) (*Account, error) {
	acc, err := s.EnsureAccount(ctx, address, bootstrap)
	if err != nil {
		return nil, err
	}
	row := s.pool.QueryRow(ctx,
		`UPDATE accounts SET "lastLoginAt" = $1 WHERE "accountID" = $2 RETURNING *`,
		nowUTC(), acc.AccountID)
	return scanAccount(row)
}

// AccountByAddress looks an account up without creating one.
func (s *Store) AccountByAddress(ctx context.Context, address string) (*Account, error) {
	return s.accountByAddress(ctx, address)
}

func (s *Store) accountByAddress(ctx context.Context, address string) (*Account, error) {
	row := s.pool.QueryRow(ctx,
		`SELECT * FROM accounts WHERE lower(address) = lower($1)`, address)
	acc, err := scanAccount(row)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, nil
	}
	return acc, err
}

func (s *Store) updateRole(ctx context.Context, accountID int, role string) (*Account, error) {
	row := s.pool.QueryRow(ctx,
		`UPDATE accounts SET role = $1 WHERE "accountID" = $2 RETURNING *`, role, accountID)
	return scanAccount(row)
}

type rowScanner interface {
	Scan(...any) error
}

func scanAccount(r rowScanner) (*Account, error) {
	var (
		id          int
		address     string
		role        string
		createdAt   *string
		lastLoginAt *string
	)
	if err := r.Scan(&id, &address, &role, &createdAt, &lastLoginAt); err != nil {
		return nil, err
	}
	return &Account{
		AccountID:   id,
		Address:     address,
		Role:        role,
		CreatedAt:   createdAt,
		LastLoginAt: lastLoginAt,
		CanEdit:     role == "admin",
	}, nil
}

// nowUTC matches nowUtc(): "YYYY-MM-DD HH:MM:SS" in UTC.
func nowUTC() string {
	return time.Now().UTC().Format("2006-01-02 15:04:05")
}

// IsBootstrapAddress reports whether the address is in the editor whitelist.
func IsBootstrapAddress(whitelist []string, address string) bool {
	a := strings.ToLower(address)
	for _, w := range whitelist {
		if strings.ToLower(w) == a {
			return true
		}
	}
	return false
}
