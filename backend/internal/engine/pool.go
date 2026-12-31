package engine

import (
	"context"
	"errors"
	"fmt"
	"log"
	"sync"
	"sync/atomic"
	"time"
)

type Pool struct {
	cfg          WorkerConfig
	size         int
	workers      chan *UCIWorker
	identity     Identity
	busy         atomic.Int64
	healthy      atomic.Int64
	onRestart    func()
	mu           sync.Mutex
	closed       bool
	closeCh      chan struct{}
	inFlight     sync.WaitGroup
	supervisors  sync.WaitGroup
}

func NewPool(size int, cfg WorkerConfig, onRestart func()) (*Pool, error) {
	if size < 1 {
		size = 1
	}

	p := &Pool{
		cfg:       cfg,
		size:      size,
		workers:   make(chan *UCIWorker, size),
		onRestart: onRestart,
		closeCh:   make(chan struct{}),
	}

	for i := 0; i < size; i++ {
		w, err := StartUCIWorker(cfg)
		if err != nil {
			_ = p.Close()
			return nil, fmt.Errorf("failed starting worker %d: %w", i, err)
		}
		if i == 0 {
			p.identity = w.Identity()
		}
		p.workers <- w
		p.healthy.Add(1)
	}

	return p, nil
}

func (p *Pool) Identity() Identity {
	return p.identity
}

func (p *Pool) PoolStats() (int, int, int) {
	return p.size, int(p.busy.Load()), int(p.healthy.Load())
}

func (p *Pool) Analyze(ctx context.Context, req SearchRequest, onFrame FrameHandler) (SearchFrame, error) {
	p.mu.Lock()
	if p.closed {
		p.mu.Unlock()
		return SearchFrame{}, errors.New("engine pool is closed")
	}
	p.inFlight.Add(1)
	p.mu.Unlock()
	defer p.inFlight.Done()

	var worker *UCIWorker
	select {
	case <-ctx.Done():
		return SearchFrame{}, ctx.Err()
	case <-p.closeCh:
		return SearchFrame{}, errors.New("engine pool is closed")
	case w := <-p.workers:
		worker = w
	}

	p.busy.Add(1)
	defer p.busy.Add(-1)

	frame, err := worker.Analyze(ctx, req, onFrame)
	needsRestart := err != nil && !errors.Is(err, context.Canceled) && !errors.Is(err, context.DeadlineExceeded)
	if !needsRestart && (errors.Is(err, context.Canceled) || errors.Is(err, context.DeadlineExceeded)) {
		if !worker.Healthy() {
			needsRestart = true
		}
	}

	p.returnOrReplace(worker, needsRestart)
	return frame, err
}

func (p *Pool) returnOrReplace(worker *UCIWorker, replace bool) {
	if !replace {
		p.mu.Lock()
		if p.closed {
			p.mu.Unlock()
			_ = worker.Close()
			p.healthy.Add(-1)
			return
		}
		p.workers <- worker
		p.mu.Unlock()
		return
	}

	p.healthy.Add(-1)
	_ = worker.Close()
	if p.onRestart != nil {
		p.onRestart()
	}

	p.mu.Lock()
	if p.closed {
		p.mu.Unlock()
		return
	}
	p.supervisors.Add(1)
	p.mu.Unlock()

	go p.respawnWorker()
}

func (p *Pool) respawnWorker() {
	defer p.supervisors.Done()

	backoff := 200 * time.Millisecond
	const maxBackoff = 5 * time.Second

	for {
		select {
		case <-p.closeCh:
			return
		default:
		}

		fresh, err := StartUCIWorker(p.cfg)
		if err != nil {
			log.Printf("engine worker respawn failed (retrying in %v): %v", backoff, err)
			timer := time.NewTimer(backoff)
			select {
			case <-p.closeCh:
				timer.Stop()
				return
			case <-timer.C:
			}
			backoff *= 2
			if backoff > maxBackoff {
				backoff = maxBackoff
			}
			continue
		}

		p.mu.Lock()
		if p.closed {
			p.mu.Unlock()
			_ = fresh.Close()
			return
		}
		p.workers <- fresh
		p.healthy.Add(1)
		p.mu.Unlock()
		return
	}
}

func (p *Pool) Close() error {
	p.mu.Lock()
	if p.closed {
		p.mu.Unlock()
		return nil
	}
	p.closed = true
	close(p.closeCh)
	p.mu.Unlock()

	p.inFlight.Wait()
	p.supervisors.Wait()

	for {
		select {
		case w := <-p.workers:
			_ = w.Close()
			p.healthy.Add(-1)
		default:
			return nil
		}
	}
}
