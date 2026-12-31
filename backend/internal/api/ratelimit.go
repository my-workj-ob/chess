package api

import (
	"container/list"
	"net"
	"net/http"
	"strings"
	"sync"
	"time"
)

type bucket struct {
	ip       string
	tokens   float64
	lastSeen time.Time
}

type RateLimiter struct {
	mu             sync.Mutex
	buckets        map[string]*list.Element
	order          *list.List
	maxBuckets     int
	ratePerSec     float64
	burst          float64
	trustedCIDRs   []*net.IPNet
	trustedIPs     []net.IP
}

func NewRateLimiter(perMinute, maxBuckets int, trustedProxies []string) *RateLimiter {
	if perMinute < 10 {
		perMinute = 60
	}
	if maxBuckets < 128 {
		maxBuckets = 10000
	}

	rl := &RateLimiter{
		buckets:    make(map[string]*list.Element, 256),
		order:      list.New(),
		maxBuckets: maxBuckets,
		ratePerSec: float64(perMinute) / 60.0,
		burst:      float64(perMinute) / 2.0,
	}

	for _, entry := range trustedProxies {
		trimmed := strings.TrimSpace(entry)
		if trimmed == "" {
			continue
		}
		if _, cidr, err := net.ParseCIDR(trimmed); err == nil {
			rl.trustedCIDRs = append(rl.trustedCIDRs, cidr)
		} else if ip := net.ParseIP(trimmed); ip != nil {
			rl.trustedIPs = append(rl.trustedIPs, ip)
		}
	}

	return rl
}

func (rl *RateLimiter) Allow(ip string) bool {
	rl.mu.Lock()
	defer rl.mu.Unlock()

	now := time.Now()
	if elem, exists := rl.buckets[ip]; exists {
		b := elem.Value.(*bucket)
		elapsed := now.Sub(b.lastSeen).Seconds()
		b.tokens += elapsed * rl.ratePerSec
		if b.tokens > rl.burst {
			b.tokens = rl.burst
		}
		b.lastSeen = now
		rl.order.MoveToFront(elem)

		if b.tokens < 1.0 {
			return false
		}
		b.tokens -= 1.0
		return true
	}

	if rl.order.Len() >= rl.maxBuckets {
		oldest := rl.order.Back()
		if oldest != nil {
			old := oldest.Value.(*bucket)
			delete(rl.buckets, old.ip)
			rl.order.Remove(oldest)
		}
	}

	b := &bucket{
		ip:       ip,
		tokens:   rl.burst - 1.0,
		lastSeen: now,
	}
	elem := rl.order.PushFront(b)
	rl.buckets[ip] = elem
	return true
}

func (rl *RateLimiter) ExtractClientIP(r *http.Request) string {
	remoteHost := r.RemoteAddr
	if host, _, err := net.SplitHostPort(r.RemoteAddr); err == nil {
		remoteHost = host
	}

	if rl.isTrustedProxy(remoteHost) {
		if cfIP := strings.TrimSpace(r.Header.Get("CF-Connecting-IP")); cfIP != "" {
			if net.ParseIP(cfIP) != nil && !rl.isTrustedProxy(cfIP) {
				return cfIP
			}
		}
		if realIP := strings.TrimSpace(r.Header.Get("X-Real-IP")); realIP != "" {
			if net.ParseIP(realIP) != nil && !rl.isTrustedProxy(realIP) {
				return realIP
			}
		}
		forwarded := strings.TrimSpace(r.Header.Get("X-Forwarded-For"))
		if forwarded != "" {
			parts := strings.Split(forwarded, ",")
			for i := len(parts) - 1; i >= 0; i-- {
				candidate := strings.TrimSpace(parts[i])
				if candidate != "" && !rl.isTrustedProxy(candidate) {
					return candidate
				}
			}
		}
	}

	return remoteHost
}

func (rl *RateLimiter) isTrustedProxy(rawIP string) bool {
	if len(rl.trustedIPs) == 0 && len(rl.trustedCIDRs) == 0 {
		return false
	}
	ip := net.ParseIP(strings.TrimSpace(rawIP))
	if ip == nil {
		return false
	}
	for _, trusted := range rl.trustedIPs {
		if trusted.Equal(ip) {
			return true
		}
	}
	for _, cidr := range rl.trustedCIDRs {
		if cidr.Contains(ip) {
			return true
		}
	}
	return false
}
