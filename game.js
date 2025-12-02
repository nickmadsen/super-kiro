// Game Configuration
const CONFIG = {
    canvas: {
        width: 1200,
        height: 600
    },
    physics: {
        gravity: 0.5,
        jumpPower: -12,
        moveSpeed: 5,
        friction: 0.85,
        acceleration: 0.5
    },
    player: {
        width: 50,
        height: 50,
        startLives: 4
    },
    camera: {
        smoothing: 0.1
    },
    colors: {
        background: '#1a1a1a',
        platform: '#787148',
        spike: '#ff4444',
        ruby: '#e74c3c',
        sapphire: '#3498db',
        diamond: '#ecf0f1',
        emerald: '#2ecc71',
        opalite: '#9b59b6'
    }
};

// Save System
const SaveSystem = {
    STORAGE_KEY: 'superKiroWorld_save',
    
    save(data) {
        try {
            const saveData = {
                highScore: data.highScore || 0,
                currentScore: data.currentScore || 0,
                lastPlayed: Date.now()
            };
            localStorage.setItem(this.STORAGE_KEY, JSON.stringify(saveData));
            return true;
        } catch (e) {
            // Handle localStorage errors (quota exceeded, access denied, etc.)
            console.warn('Failed to save to localStorage:', e);
            return false;
        }
    },
    
    load() {
        try {
            const data = localStorage.getItem(this.STORAGE_KEY);
            if (data) {
                return JSON.parse(data);
            }
        } catch (e) {
            console.warn('Failed to load from localStorage:', e);
        }
        // Return default values if load fails
        return {
            highScore: 0,
            currentScore: 0,
            lastPlayed: null
        };
    },
    
    getHighScore() {
        const data = this.load();
        return data.highScore || 0;
    },
    
    updateHighScore(score) {
        const currentHighScore = this.getHighScore();
        if (score > currentHighScore) {
            this.save({ highScore: score, currentScore: score });
            // Trigger confetti particles for new high score
            ParticleManager.createConfetti();
            return true; // New high score!
        }
        return false;
    },
    
    getCurrentScore() {
        const data = this.load();
        return data.currentScore || 0;
    },
    
    saveCurrentScore(score) {
        const highScore = this.getHighScore();
        this.save({ highScore: highScore, currentScore: score });
    }
};

// Game State
const game = {
    canvas: null,
    ctx: null,
    player: null,
    camera: { x: 0, y: 0 },
    keys: {},
    score: 0,
    highScore: 0,
    lives: CONFIG.player.startLives,
    currentLevel: 1,
    levelData: null,
    gameLoop: null,
    playerImage: new Image(),
    nextLifeAt: 500,
    paused: false,
    pauseTimer: 0,
    frameCount: 0 // For goal animation
};

// Player Class
class Player {
    constructor(x, y) {
        this.x = x;
        this.y = y;
        this.width = CONFIG.player.width;
        this.height = CONFIG.player.height;
        this.velocityX = 0;
        this.velocityY = 0;
        this.targetVelocityX = 0;
        this.onGround = false;
        this.invincible = false;
        this.invincibleTimer = 0;
        this.ridingBlocker = null; // Track which blocker player is standing on
    }

    update() {
        // Horizontal movement with acceleration
        if (game.keys['ArrowLeft'] || game.keys['a']) {
            this.targetVelocityX = -CONFIG.physics.moveSpeed;
        } else if (game.keys['ArrowRight'] || game.keys['d']) {
            this.targetVelocityX = CONFIG.physics.moveSpeed;
        } else {
            this.targetVelocityX = 0;
        }

        // Smooth acceleration/deceleration
        const accel = CONFIG.physics.acceleration;
        if (Math.abs(this.targetVelocityX - this.velocityX) < accel) {
            this.velocityX = this.targetVelocityX;
        } else if (this.velocityX < this.targetVelocityX) {
            this.velocityX += accel;
        } else if (this.velocityX > this.targetVelocityX) {
            this.velocityX -= accel;
        }

        // Apply friction when no input
        if (this.targetVelocityX === 0) {
            this.velocityX *= CONFIG.physics.friction;
        }

        // Jumping
        if ((game.keys['ArrowUp'] || game.keys['w'] || game.keys[' ']) && this.onGround) {
            this.velocityY = CONFIG.physics.jumpPower;
            this.onGround = false;
        }

        // Apply gravity
        this.velocityY += CONFIG.physics.gravity;

        // Update position
        this.x += this.velocityX;
        this.y += this.velocityY;

        // Generate trail particles based on velocity
        // Trail spawns at center of player
        ParticleManager.createTrail(
            this.x + this.width / 2,
            this.y + this.height / 2,
            this.velocityX,
            this.velocityY
        );

        // Check collisions
        this.onGround = false;
        this.checkPlatformCollisions();
        this.checkHazardCollisions();
        this.checkCollectibleCollisions();
        this.checkLevelComplete();

        // Update invincibility
        if (this.invincible) {
            this.invincibleTimer--;
            if (this.invincibleTimer <= 0) {
                this.invincible = false;
            }
        }

        // Prevent falling through bottom
        if (this.y > CONFIG.canvas.height + 100) {
            this.die();
        }
    }

    checkPlatformCollisions() {
        game.levelData.platforms.forEach(platform => {
            if (this.intersects(platform)) {
                // Bottom collision
                if (this.velocityY > 0 && this.y + this.height - this.velocityY <= platform.y) {
                    this.y = platform.y - this.height;
                    this.velocityY = 0;
                    this.onGround = true;
                }
                // Top collision
                else if (this.velocityY < 0 && this.y - this.velocityY >= platform.y + platform.height) {
                    this.y = platform.y + platform.height;
                    this.velocityY = 0;
                }
                // Side collisions
                else {
                    if (this.velocityX > 0) {
                        this.x = platform.x - this.width;
                    } else if (this.velocityX < 0) {
                        this.x = platform.x + platform.width;
                    }
                    this.velocityX = 0;
                }
            }
        });
    }

    checkHazardCollisions() {
        if (this.invincible) return;

        // Check spikes
        game.levelData.spikes.forEach(spike => {
            if (this.intersects(spike)) {
                this.die();
            }
        });

        // Check pits (falling below certain y)
        game.levelData.pits.forEach(pit => {
            if (this.x + this.width > pit.x && this.x < pit.x + pit.width && this.y > pit.y) {
                this.die();
            }
        });

        // Check dynamic blockers with directional collision detection
        this.ridingBlocker = null; // Reset riding state
        
        game.levelData.blockers.forEach(blocker => {
            const collisionDirection = blocker.checkPlayerCollision(this);
            
            if (collisionDirection === 'top') {
                // Platform behavior - player lands on top
                this.y = blocker.y - this.height;
                this.velocityY = 0;
                this.onGround = true;
                this.ridingBlocker = blocker;
            } else if (collisionDirection === 'bottom' || collisionDirection === 'left' || collisionDirection === 'right') {
                // Hazard behavior - collision from side or bottom
                this.die();
            }
        });
        
        // Inherit blocker motion if riding one
        if (this.ridingBlocker) {
            this.x += this.ridingBlocker.speedX;
            this.y += this.ridingBlocker.speedY;
        }
    }

    checkCollectibleCollisions() {
        game.levelData.jewels = game.levelData.jewels.filter(jewel => {
            // Create a proper collision box for the jewel
            const jewelBox = {
                x: jewel.x,
                y: jewel.y,
                width: 30,
                height: 30
            };
            if (this.intersects(jewelBox)) {
                // Create sparkle particles at jewel center
                ParticleManager.createSparkles(
                    jewel.x + 15,
                    jewel.y + 15,
                    jewel.type
                );
                
                game.score += 100;
                
                // Check for bonus life
                if (game.score >= game.nextLifeAt) {
                    game.lives++;
                    game.nextLifeAt += 500;
                }
                
                // Check and update high score
                if (SaveSystem.updateHighScore(game.score)) {
                    game.highScore = game.score;
                }
                
                updateHUD();
                return false;
            }
            return true;
        });
    }

    checkLevelComplete() {
        if (game.levelData.goal && this.intersects(game.levelData.goal)) {
            levelComplete();
        }
    }

    intersects(obj) {
        return this.x < obj.x + obj.width &&
               this.x + this.width > obj.x &&
               this.y < obj.y + obj.height &&
               this.y + this.height > obj.y;
    }

    die() {
        // Create explosion particles at player center
        ParticleManager.createExplosion(
            this.x + this.width / 2,
            this.y + this.height / 2
        );
        
        // Trigger pause mechanism (90 frames = 1.5 seconds at 60fps)
        game.paused = true;
        game.pauseTimer = 90;
        
        if (game.lives > 0) {
            game.lives--;
            updateHUD();
        }
        
        if (game.lives <= 0) {
            // Delay game over until after pause
            setTimeout(() => {
                gameOver();
            }, 1500); // 1.5 seconds
        } else {
            // Respawn will happen after pause completes
        }
    }

    respawn() {
        this.x = game.levelData.startX;
        this.y = game.levelData.startY;
        this.velocityX = 0;
        this.velocityY = 0;
        this.invincible = true;
        this.invincibleTimer = 120; // 2 seconds at 60fps
        this.ridingBlocker = null;
    }

    draw(ctx) {
        ctx.save();
        
        // Flashing effect when invincible
        if (this.invincible && Math.floor(this.invincibleTimer / 10) % 2 === 0) {
            ctx.globalAlpha = 0.5;
        }
        
        if (game.playerImage.complete) {
            ctx.drawImage(game.playerImage, this.x, this.y, this.width, this.height);
        } else {
            // Fallback rectangle
            ctx.fillStyle = '#790ECB';
            ctx.fillRect(this.x, this.y, this.width, this.height);
        }
        
        ctx.restore();
    }
}

// Dynamic Blocker Class
class DynamicBlocker {
    constructor(x, y, width, height, speedX, speedY, rangeX, rangeY) {
        this.x = x;
        this.y = y;
        this.startX = x;
        this.startY = y;
        this.width = width;
        this.height = height;
        this.speedX = speedX;
        this.speedY = speedY;
        this.rangeX = rangeX;
        this.rangeY = rangeY;
        this.isPlatform = true; // Can be ridden from top
    }

    update() {
        this.x += this.speedX;
        this.y += this.speedY;

        // Bounce within range
        if (Math.abs(this.x - this.startX) > this.rangeX) {
            this.speedX *= -1;
        }
        if (Math.abs(this.y - this.startY) > this.rangeY) {
            this.speedY *= -1;
        }
    }

    checkPlayerCollision(player) {
        // Check if there's any collision first
        if (!(player.x < this.x + this.width &&
              player.x + player.width > this.x &&
              player.y < this.y + this.height &&
              player.y + player.height > this.y)) {
            return null;
        }

        // Calculate overlap amounts
        const overlapX = Math.min(
            player.x + player.width - this.x,
            this.x + this.width - player.x
        );
        const overlapY = Math.min(
            player.y + player.height - this.y,
            this.y + this.height - player.y
        );

        // Determine collision direction based on smaller overlap
        if (overlapY < overlapX) {
            // Vertical collision (top or bottom)
            // Check if player is coming from above (falling down)
            // Use a more lenient check: if player's center is above blocker's center
            const playerCenterY = player.y + player.height / 2;
            const blockerCenterY = this.y + this.height / 2;
            
            if (player.velocityY >= 0 && playerCenterY < blockerCenterY) {
                return 'top';
            } else {
                return 'bottom';
            }
        } else {
            // Horizontal collision (left or right)
            if (player.x + player.width / 2 < this.x + this.width / 2) {
                return 'left';
            } else {
                return 'right';
            }
        }
    }

    draw(ctx) {
        ctx.fillStyle = '#ff4444';
        ctx.fillRect(this.x, this.y, this.width, this.height);
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 2;
        ctx.strokeRect(this.x, this.y, this.width, this.height);
        
        // Visual indicator for platform capability (small line on top)
        if (this.isPlatform) {
            ctx.strokeStyle = '#00ff00';
            ctx.lineWidth = 3;
            ctx.beginPath();
            ctx.moveTo(this.x, this.y);
            ctx.lineTo(this.x + this.width, this.y);
            ctx.stroke();
        }
    }
}

// Particle Base Class
class Particle {
    constructor(x, y, velocityX, velocityY, color, lifetime) {
        this.x = x;
        this.y = y;
        this.velocityX = velocityX;
        this.velocityY = velocityY;
        this.color = color;
        this.lifetime = lifetime;
        this.maxLifetime = lifetime;
        this.opacity = 1.0;
    }
    
    update() {
        // Update position
        this.x += this.velocityX;
        this.y += this.velocityY;
        
        // Decrease lifetime
        this.lifetime--;
        
        // Calculate opacity fade based on remaining lifetime
        this.opacity = this.lifetime / this.maxLifetime;
        
        // Return true if alive, false if dead
        return this.lifetime > 0 && this.opacity > 0;
    }
    
    draw(ctx) {
        ctx.save();
        ctx.globalAlpha = this.opacity;
        ctx.fillStyle = this.color;
        ctx.fillRect(this.x - 2, this.y - 2, 4, 4);
        ctx.restore();
    }
}

// Trail Particle Class
class TrailParticle extends Particle {
    constructor(x, y, velocityX, velocityY) {
        // Semi-transparent purple color
        const color = 'rgba(121, 14, 203, 0.6)';
        // Random lifetime between 15-30 frames
        const lifetime = 15 + Math.random() * 15;
        
        super(x, y, velocityX, velocityY, color, lifetime);
        
        // Trail particles have a size that can vary
        this.size = 3 + Math.random() * 3;
    }
    
    draw(ctx) {
        ctx.save();
        ctx.globalAlpha = this.opacity;
        ctx.fillStyle = this.color;
        // Draw circular trail particles
        ctx.beginPath();
        ctx.arc(this.x, this.y, this.size, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
    }
}

// Explosion Particle Class
class ExplosionParticle extends Particle {
    constructor(x, y, angle) {
        // Random explosion colors (red, orange, yellow)
        const colors = ['#ff4444', '#ff8844', '#ffcc44'];
        const color = colors[Math.floor(Math.random() * colors.length)];
        
        // Random lifetime between 30-45 frames (0.5-0.75 seconds)
        const lifetime = 30 + Math.random() * 15;
        
        // Outward velocity based on angle
        const speed = 2 + Math.random() * 3;
        const velocityX = Math.cos(angle) * speed;
        const velocityY = Math.sin(angle) * speed;
        
        super(x, y, velocityX, velocityY, color, lifetime);
        
        // Explosion particles have varying sizes
        this.size = 4 + Math.random() * 4;
    }
    
    update() {
        // Apply slight gravity to explosion particles
        this.velocityY += 0.1;
        
        return super.update();
    }
    
    draw(ctx) {
        ctx.save();
        ctx.globalAlpha = this.opacity;
        ctx.fillStyle = this.color;
        // Draw circular explosion particles
        ctx.beginPath();
        ctx.arc(this.x, this.y, this.size, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
    }
}

// Sparkle Particle Class
class SparkleParticle extends Particle {
    constructor(x, y, jewelType) {
        // Match sparkle color to jewel type
        const color = CONFIG.colors[jewelType];
        
        // Random lifetime between 30-40 frames (0.5-0.67 seconds)
        const lifetime = 30 + Math.random() * 10;
        
        // Upward and outward motion
        const angle = -Math.PI / 2 + (Math.random() - 0.5) * Math.PI / 2; // Upward cone
        const speed = 2 + Math.random() * 2;
        const velocityX = Math.cos(angle) * speed;
        const velocityY = Math.sin(angle) * speed;
        
        super(x, y, velocityX, velocityY, color, lifetime);
        
        // Sparkle particles have smaller sizes
        this.size = 3 + Math.random() * 3;
    }
    
    update() {
        // Apply slight gravity to sparkle particles
        this.velocityY += 0.15;
        
        return super.update();
    }
    
    draw(ctx) {
        ctx.save();
        ctx.globalAlpha = this.opacity;
        ctx.fillStyle = this.color;
        
        // Draw sparkle as a star shape
        ctx.beginPath();
        for (let i = 0; i < 5; i++) {
            const angle = (i * 4 * Math.PI) / 5 - Math.PI / 2;
            const radius = i % 2 === 0 ? this.size : this.size / 2;
            const px = this.x + Math.cos(angle) * radius;
            const py = this.y + Math.sin(angle) * radius;
            if (i === 0) {
                ctx.moveTo(px, py);
            } else {
                ctx.lineTo(px, py);
            }
        }
        ctx.closePath();
        ctx.fill();
        
        ctx.restore();
    }
}

// Confetti Particle Class
class ConfettiParticle extends Particle {
    constructor(x, y) {
        // Kiro brand colors (purple, white, light purple, pink)
        const colors = ['#790ECB', '#ffffff', '#9b59b6', '#e91e63'];
        const color = colors[Math.floor(Math.random() * colors.length)];
        
        // Random lifetime between 120-180 frames (2-3 seconds)
        const lifetime = 120 + Math.random() * 60;
        
        // Downward motion with random horizontal drift
        const velocityX = (Math.random() - 0.5) * 3; // Random horizontal drift
        const velocityY = Math.random() * 2 + 1; // Initial downward velocity
        
        super(x, y, velocityX, velocityY, color, lifetime);
        
        // Confetti particles have varying sizes
        this.size = 6 + Math.random() * 6;
        
        // Rotation properties
        this.rotation = Math.random() * Math.PI * 2;
        this.rotationSpeed = (Math.random() - 0.5) * 0.2;
        
        // Gravity for confetti
        this.gravity = 0.1;
    }
    
    update() {
        // Apply gravity for downward motion
        this.velocityY += this.gravity;
        
        // Update rotation
        this.rotation += this.rotationSpeed;
        
        // Check if below canvas (spatial cleanup)
        if (this.y > CONFIG.canvas.height) {
            return false; // Remove particle
        }
        
        return super.update();
    }
    
    draw(ctx) {
        ctx.save();
        ctx.globalAlpha = this.opacity;
        ctx.fillStyle = this.color;
        
        // Translate to particle position and rotate
        ctx.translate(this.x, this.y);
        ctx.rotate(this.rotation);
        
        // Draw confetti as a rectangle
        ctx.fillRect(-this.size / 2, -this.size / 4, this.size, this.size / 2);
        
        ctx.restore();
    }
}

// Graphics System
const GraphicsSystem = {
    patterns: {},
    initialized: false,
    
    initPatterns(ctx) {
        if (this.initialized) return;
        
        // Create platform brick texture pattern (16x16 repeating)
        const brickCanvas = document.createElement('canvas');
        brickCanvas.width = 16;
        brickCanvas.height = 16;
        const brickCtx = brickCanvas.getContext('2d');
        
        // Draw brick pattern
        // Base brick color
        brickCtx.fillStyle = CONFIG.colors.platform;
        brickCtx.fillRect(0, 0, 16, 16);
        
        // Darker mortar lines
        brickCtx.strokeStyle = '#5a5438';
        brickCtx.lineWidth = 1;
        
        // Horizontal mortar line
        brickCtx.beginPath();
        brickCtx.moveTo(0, 8);
        brickCtx.lineTo(16, 8);
        brickCtx.stroke();
        
        // Vertical mortar lines (offset for brick pattern)
        brickCtx.beginPath();
        brickCtx.moveTo(8, 0);
        brickCtx.lineTo(8, 8);
        brickCtx.stroke();
        
        brickCtx.beginPath();
        brickCtx.moveTo(0, 8);
        brickCtx.lineTo(0, 16);
        brickCtx.stroke();
        
        // Add subtle shading for depth
        brickCtx.fillStyle = 'rgba(255, 255, 255, 0.1)';
        brickCtx.fillRect(0, 0, 16, 1);
        brickCtx.fillRect(0, 0, 1, 16);
        
        brickCtx.fillStyle = 'rgba(0, 0, 0, 0.1)';
        brickCtx.fillRect(0, 15, 16, 1);
        brickCtx.fillRect(15, 0, 1, 16);
        
        // Create pattern from canvas
        this.patterns.platformTexture = ctx.createPattern(brickCanvas, 'repeat');
        
        // Initialize parallax background layers
        this.patterns.backgroundLayers = [
            {
                name: 'far-stars',
                speed: 0.1,
                yOffset: 0,
                stars: this.generateStars(100, 1, 2) // 100 small stars
            },
            {
                name: 'mid-stars',
                speed: 0.3,
                yOffset: 0,
                stars: this.generateStars(50, 2, 3) // 50 medium stars
            },
            {
                name: 'near-grid',
                speed: 0.5,
                yOffset: 0,
                gridSize: 100
            }
        ];
        
        this.initialized = true;
    },
    
    generateStars(count, minSize, maxSize) {
        const stars = [];
        for (let i = 0; i < count; i++) {
            stars.push({
                x: Math.random() * 3000, // Spread across wider area
                y: Math.random() * CONFIG.canvas.height,
                size: minSize + Math.random() * (maxSize - minSize),
                brightness: 0.3 + Math.random() * 0.7
            });
        }
        return stars;
    },
    
    drawParallaxBackground(ctx, cameraX) {
        // Ensure patterns are initialized
        if (!this.initialized) {
            this.initPatterns(ctx);
        }
        
        // Draw each parallax layer
        this.patterns.backgroundLayers.forEach(layer => {
            ctx.save();
            
            // Calculate parallax offset
            const parallaxOffset = cameraX * layer.speed;
            
            if (layer.stars) {
                // Draw stars
                layer.stars.forEach(star => {
                    // Wrap stars horizontally for infinite scrolling
                    const starX = (star.x - parallaxOffset) % 3000;
                    const adjustedX = starX < 0 ? starX + 3000 : starX;
                    
                    // Only draw if visible on screen
                    if (adjustedX >= -10 && adjustedX <= CONFIG.canvas.width + 10) {
                        ctx.fillStyle = `rgba(255, 255, 255, ${star.brightness})`;
                        ctx.beginPath();
                        ctx.arc(adjustedX, star.y, star.size, 0, Math.PI * 2);
                        ctx.fill();
                    }
                });
            } else if (layer.gridSize) {
                // Draw grid pattern
                ctx.strokeStyle = 'rgba(121, 14, 203, 0.1)'; // Subtle purple grid
                ctx.lineWidth = 1;
                
                const gridSize = layer.gridSize;
                const startX = Math.floor(-parallaxOffset / gridSize) * gridSize;
                const endX = startX + CONFIG.canvas.width + gridSize * 2;
                
                // Vertical lines
                for (let x = startX; x < endX; x += gridSize) {
                    const screenX = x + parallaxOffset;
                    ctx.beginPath();
                    ctx.moveTo(screenX, 0);
                    ctx.lineTo(screenX, CONFIG.canvas.height);
                    ctx.stroke();
                }
                
                // Horizontal lines
                for (let y = 0; y < CONFIG.canvas.height; y += gridSize) {
                    ctx.beginPath();
                    ctx.moveTo(-parallaxOffset, y);
                    ctx.lineTo(-parallaxOffset + CONFIG.canvas.width, y);
                    ctx.stroke();
                }
            }
            
            ctx.restore();
        });
    },
    
    drawTexturedPlatform(ctx, platform) {
        // Ensure patterns are initialized
        if (!this.initialized) {
            this.initPatterns(ctx);
        }
        
        // Draw platform with brick texture
        if (this.patterns.platformTexture) {
            ctx.fillStyle = this.patterns.platformTexture;
            ctx.fillRect(platform.x, platform.y, platform.width, platform.height);
        } else {
            // Fallback to solid color
            ctx.fillStyle = CONFIG.colors.platform;
            ctx.fillRect(platform.x, platform.y, platform.width, platform.height);
        }
        
        // Draw border
        ctx.strokeStyle = '#555';
        ctx.lineWidth = 2;
        ctx.strokeRect(platform.x, platform.y, platform.width, platform.height);
    }
};

// Particle Manager
const ParticleManager = {
    particles: [],
    trailParticles: [],
    
    createTrail(x, y, velocityX, velocityY) {
        // Calculate velocity magnitude to scale trail generation
        const speed = Math.sqrt(velocityX * velocityX + velocityY * velocityY);
        
        // Only generate trails when moving (speed > 0.5)
        if (speed < 0.5) return;
        
        // Scale trail frequency with speed
        // Higher speed = more particles
        const particleCount = Math.floor(speed / 2);
        
        for (let i = 0; i < particleCount; i++) {
            // Add some randomness to particle position
            const offsetX = (Math.random() - 0.5) * 10;
            const offsetY = (Math.random() - 0.5) * 10;
            
            // Trail particles move slowly in opposite direction of player
            const trailVelX = -velocityX * 0.1 + (Math.random() - 0.5) * 0.5;
            const trailVelY = -velocityY * 0.1 + (Math.random() - 0.5) * 0.5;
            
            this.trailParticles.push(new TrailParticle(
                x + offsetX,
                y + offsetY,
                trailVelX,
                trailVelY
            ));
        }
        
        // Limit trail particle count to prevent performance issues
        if (this.trailParticles.length > 200) {
            this.trailParticles = this.trailParticles.slice(-200);
        }
    },
    
    createExplosion(x, y) {
        // Create burst of explosion particles in all directions
        const particleCount = 20 + Math.floor(Math.random() * 10); // 20-30 particles
        
        for (let i = 0; i < particleCount; i++) {
            // Distribute particles evenly in a circle
            const angle = (Math.PI * 2 * i) / particleCount + (Math.random() - 0.5) * 0.3;
            this.particles.push(new ExplosionParticle(x, y, angle));
        }
    },
    
    createSparkles(x, y, jewelType) {
        // Create sparkle particles with upward motion
        const particleCount = 10 + Math.floor(Math.random() * 5); // 10-15 particles
        
        for (let i = 0; i < particleCount; i++) {
            this.particles.push(new SparkleParticle(x, y, jewelType));
        }
    },
    
    createConfetti() {
        // Create confetti particles across the screen width
        const particleCount = 30 + Math.floor(Math.random() * 20); // 30-50 particles
        
        for (let i = 0; i < particleCount; i++) {
            // Distribute confetti across the visible screen width
            // Use camera position to spawn confetti in visible area
            const x = game.camera.x + Math.random() * CONFIG.canvas.width;
            const y = -20 - Math.random() * 50; // Start above screen
            
            this.particles.push(new ConfettiParticle(x, y));
        }
    },
    
    update() {
        // Update trail particles and remove dead ones
        this.trailParticles = this.trailParticles.filter(particle => particle.update());
        
        // Update effect particles and remove dead ones
        this.particles = this.particles.filter(particle => particle.update());
    },
    
    drawTrails(ctx) {
        // Draw trail particles (called before player)
        this.trailParticles.forEach(particle => particle.draw(ctx));
    },
    
    drawEffects(ctx) {
        // Draw all other particles (called after player)
        this.particles.forEach(particle => particle.draw(ctx));
    }
};

// Level Definitions
const LEVELS = {
    1: {
        name: "The Beginning",
        startX: 100,
        startY: 400,
        platforms: [
            { x: 0, y: 500, width: 400, height: 100 },
            { x: 500, y: 450, width: 200, height: 50 },
            { x: 800, y: 400, width: 200, height: 50 },
            { x: 1100, y: 350, width: 200, height: 50 },
            { x: 1400, y: 300, width: 300, height: 50 },
            { x: 1800, y: 400, width: 400, height: 50 },
            { x: 2300, y: 500, width: 500, height: 100 }
        ],
        spikes: [
            { x: 700, y: 480, width: 100, height: 20 }
        ],
        pits: [
            { x: 400, y: 600, width: 100, height: 100 }
        ],
        blockers: [],
        jewels: [
            { x: 550, y: 400, type: 'ruby' },
            { x: 850, y: 350, type: 'sapphire' },
            { x: 1150, y: 300, type: 'diamond' },
            { x: 1500, y: 250, type: 'emerald' },
            { x: 2000, y: 350, type: 'opalite' }
        ],
        goal: { x: 2600, y: 400, width: 80, height: 100 }
    },
    2: {
        name: "Sky High",
        startX: 100,
        startY: 400,
        platforms: [
            { x: 0, y: 500, width: 300, height: 100 },
            { x: 350, y: 450, width: 150, height: 30 },
            { x: 650, y: 400, width: 150, height: 30 },
            { x: 900, y: 350, width: 150, height: 30 },
            { x: 1150, y: 300, width: 150, height: 30 },
            { x: 1400, y: 250, width: 150, height: 30 },
            { x: 1650, y: 300, width: 150, height: 30 },
            { x: 1900, y: 350, width: 150, height: 30 },
            { x: 2150, y: 400, width: 150, height: 30 },
            { x: 2400, y: 450, width: 400, height: 150 }
        ],
        spikes: [
            { x: 550, y: 430, width: 100, height: 20 },
            { x: 1800, y: 380, width: 100, height: 20 }
        ],
        pits: [
            { x: 300, y: 600, width: 100, height: 100 }
        ],
        blockers: [
            new DynamicBlocker(800, 200, 40, 40, 2, 0, 100, 0),
            new DynamicBlocker(1500, 150, 40, 40, 0, 2, 0, 100)
        ],
        jewels: [
            { x: 450, y: 400, type: 'ruby' },
            { x: 700, y: 350, type: 'sapphire' },
            { x: 1200, y: 250, type: 'diamond' },
            { x: 1450, y: 200, type: 'emerald' },
            { x: 1700, y: 250, type: 'opalite' },
            { x: 2200, y: 350, type: 'ruby' }
        ],
        goal: { x: 2650, y: 350, width: 80, height: 100 }
    },
    3: {
        name: "The Gauntlet",
        startX: 100,
        startY: 400,
        platforms: [
            { x: 0, y: 500, width: 250, height: 100 },
            { x: 350, y: 450, width: 100, height: 30 },
            { x: 550, y: 400, width: 100, height: 30 },
            { x: 750, y: 350, width: 100, height: 30 },
            { x: 950, y: 300, width: 100, height: 30 },
            { x: 1150, y: 250, width: 100, height: 30 },
            { x: 1350, y: 300, width: 100, height: 30 },
            { x: 1550, y: 350, width: 100, height: 30 },
            { x: 1750, y: 300, width: 100, height: 30 },
            { x: 1950, y: 250, width: 100, height: 30 },
            { x: 2150, y: 300, width: 100, height: 30 },
            { x: 2350, y: 400, width: 100, height: 30 },
            { x: 2550, y: 500, width: 500, height: 100 }
        ],
        spikes: [
            { x: 450, y: 480, width: 100, height: 20 },
            { x: 850, y: 380, width: 100, height: 20 },
            { x: 1250, y: 280, width: 100, height: 20 },
            { x: 1650, y: 380, width: 100, height: 20 }
        ],
        pits: [
            { x: 250, y: 600, width: 100, height: 100 },
            { x: 650, y: 600, width: 100, height: 100 }
        ],
        blockers: [
            new DynamicBlocker(650, 200, 40, 40, 3, 0, 150, 0),
            new DynamicBlocker(1050, 150, 40, 40, 0, 3, 0, 100),
            new DynamicBlocker(1450, 200, 40, 40, -2, 2, 100, 100),
            new DynamicBlocker(1850, 200, 40, 40, 2, -2, 100, 100)
        ],
        jewels: [
            { x: 400, y: 400, type: 'ruby' },
            { x: 600, y: 350, type: 'sapphire' },
            { x: 800, y: 300, type: 'diamond' },
            { x: 1000, y: 250, type: 'emerald' },
            { x: 1200, y: 200, type: 'opalite' },
            { x: 1400, y: 250, type: 'ruby' },
            { x: 1600, y: 300, type: 'sapphire' },
            { x: 2000, y: 200, type: 'diamond' },
            { x: 2400, y: 350, type: 'emerald' }
        ],
        goal: { x: 2850, y: 400, width: 80, height: 100 }
    }
};

// Initialize Game
function init() {
    game.canvas = document.getElementById('gameCanvas');
    game.ctx = game.canvas.getContext('2d');
    game.canvas.width = CONFIG.canvas.width;
    game.canvas.height = CONFIG.canvas.height;
    
    // Load high score from storage
    game.highScore = SaveSystem.getHighScore();
    
    // Load player image
    game.playerImage.src = 'kiro-logo.png';
    
    // Event listeners
    document.addEventListener('keydown', (e) => {
        game.keys[e.key] = true;
        if (e.key === ' ') e.preventDefault();
    });
    
    document.addEventListener('keyup', (e) => {
        game.keys[e.key] = false;
    });
    
    // Menu buttons
    document.querySelectorAll('.level-btn').forEach(btn => {
        btn.addEventListener('click', () => {
            const level = parseInt(btn.dataset.level);
            startLevel(level);
        });
    });
    
    document.getElementById('restart-btn').addEventListener('click', () => {
        showScreen('menu-screen');
    });
    
    document.getElementById('next-level-btn').addEventListener('click', () => {
        const nextLevel = game.currentLevel + 1;
        if (LEVELS[nextLevel]) {
            startLevel(nextLevel);
        } else {
            showScreen('menu-screen');
        }
    });
    
    document.getElementById('menu-btn').addEventListener('click', () => {
        showScreen('menu-screen');
    });
}

function startLevel(levelNum) {
    game.currentLevel = levelNum;
    game.levelData = JSON.parse(JSON.stringify(LEVELS[levelNum]));
    
    // Recreate blocker instances
    game.levelData.blockers = LEVELS[levelNum].blockers.map(b => 
        new DynamicBlocker(b.startX, b.startY, b.width, b.height, b.speedX, b.speedY, b.rangeX, b.rangeY)
    );
    
    game.player = new Player(game.levelData.startX, game.levelData.startY);
    game.camera.x = 0;
    game.camera.y = 0;
    
    // Reset lives and score tracking when starting from menu
    if (game.lives === 0) {
        game.lives = CONFIG.player.startLives;
        game.score = 0;
        game.nextLifeAt = 500;
    }
    
    updateHUD();
    showScreen('game-screen');
    
    if (game.gameLoop) cancelAnimationFrame(game.gameLoop);
    gameLoop();
}

function gameLoop() {
    update();
    render();
    game.gameLoop = requestAnimationFrame(gameLoop);
}

function update() {
    // Increment frame counter for animations
    game.frameCount++;
    
    // Handle pause mechanism
    if (game.paused) {
        game.pauseTimer--;
        
        // Only update particles during pause
        ParticleManager.update();
        
        if (game.pauseTimer <= 0) {
            game.paused = false;
            // Respawn player after pause if they have lives
            if (game.lives > 0) {
                game.player.respawn();
            }
        }
        return; // Don't update game logic during pause
    }
    
    game.player.update();
    
    // Update dynamic blockers
    game.levelData.blockers.forEach(blocker => blocker.update());
    
    // Update particles
    ParticleManager.update();
    
    // Update camera
    const targetX = game.player.x - CONFIG.canvas.width / 3;
    game.camera.x += (targetX - game.camera.x) * CONFIG.camera.smoothing;
    game.camera.x = Math.max(0, game.camera.x);
}

function render() {
    const ctx = game.ctx;
    
    // Clear canvas
    ctx.fillStyle = CONFIG.colors.background;
    ctx.fillRect(0, 0, CONFIG.canvas.width, CONFIG.canvas.height);
    
    // Draw parallax background (before camera translation)
    GraphicsSystem.drawParallaxBackground(ctx, game.camera.x);
    
    ctx.save();
    ctx.translate(-game.camera.x, 0);
    
    // Draw platforms with texture
    game.levelData.platforms.forEach(platform => {
        GraphicsSystem.drawTexturedPlatform(ctx, platform);
    });
    
    // Draw spikes
    ctx.fillStyle = CONFIG.colors.spike;
    game.levelData.spikes.forEach(spike => {
        drawSpike(ctx, spike);
    });
    
    // Draw blockers
    game.levelData.blockers.forEach(blocker => blocker.draw(ctx));
    
    // Draw jewels
    game.levelData.jewels.forEach(jewel => {
        drawJewel(ctx, jewel);
    });
    
    // Draw goal with animation
    drawGoal(ctx, game.levelData.goal, game.frameCount);
    
    // Draw trail particles (z-layer below player)
    ParticleManager.drawTrails(ctx);
    
    // Draw player
    game.player.draw(ctx);
    
    // Draw effect particles (z-layer above player)
    ParticleManager.drawEffects(ctx);
    
    ctx.restore();
}

function drawSpike(ctx, spike) {
    const numSpikes = Math.floor(spike.width / 20);
    
    for (let i = 0; i < numSpikes; i++) {
        const x = spike.x + i * 20;
        const baseY = spike.y + spike.height;
        const tipY = spike.y;
        
        // Draw main spike body
        ctx.fillStyle = CONFIG.colors.spike;
        ctx.beginPath();
        ctx.moveTo(x, baseY);
        ctx.lineTo(x + 10, tipY);
        ctx.lineTo(x + 20, baseY);
        ctx.closePath();
        ctx.fill();
        
        // Add highlight on left edge (metallic shine)
        ctx.strokeStyle = '#ff8888';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(x + 2, baseY - 2);
        ctx.lineTo(x + 10, tipY + 4);
        ctx.stroke();
        
        // Add shadow on right edge (metallic depth)
        ctx.strokeStyle = '#aa0000';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(x + 10, tipY + 4);
        ctx.lineTo(x + 18, baseY - 2);
        ctx.stroke();
        
        // Add small rivet at base
        ctx.fillStyle = '#666666';
        ctx.beginPath();
        ctx.arc(x + 10, baseY - 3, 2, 0, Math.PI * 2);
        ctx.fill();
    }
}

function drawJewel(ctx, jewel) {
    const size = 20;
    const centerX = jewel.x + 15; // Center of 30x30 jewel box
    const centerY = jewel.y + 15;
    
    const baseColor = CONFIG.colors[jewel.type];
    
    // Draw outer diamond shape
    ctx.fillStyle = baseColor;
    ctx.beginPath();
    ctx.moveTo(centerX, centerY - size / 2);        // Top
    ctx.lineTo(centerX + size / 2, centerY);        // Right
    ctx.lineTo(centerX, centerY + size / 2);        // Bottom
    ctx.lineTo(centerX - size / 2, centerY);        // Left
    ctx.closePath();
    ctx.fill();
    
    // Draw internal facets with lighter shade (highlights)
    ctx.fillStyle = lightenColor(baseColor, 0.3);
    
    // Top left facet
    ctx.beginPath();
    ctx.moveTo(centerX, centerY - size / 2);
    ctx.lineTo(centerX - size / 4, centerY - size / 4);
    ctx.lineTo(centerX, centerY);
    ctx.closePath();
    ctx.fill();
    
    // Top right facet
    ctx.beginPath();
    ctx.moveTo(centerX, centerY - size / 2);
    ctx.lineTo(centerX + size / 4, centerY - size / 4);
    ctx.lineTo(centerX, centerY);
    ctx.closePath();
    ctx.fill();
    
    // Draw internal facets with darker shade (shadows)
    ctx.fillStyle = darkenColor(baseColor, 0.3);
    
    // Bottom left facet
    ctx.beginPath();
    ctx.moveTo(centerX, centerY + size / 2);
    ctx.lineTo(centerX - size / 4, centerY + size / 4);
    ctx.lineTo(centerX, centerY);
    ctx.closePath();
    ctx.fill();
    
    // Bottom right facet
    ctx.beginPath();
    ctx.moveTo(centerX, centerY + size / 2);
    ctx.lineTo(centerX + size / 4, centerY + size / 4);
    ctx.lineTo(centerX, centerY);
    ctx.closePath();
    ctx.fill();
    
    // Draw outline
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(centerX, centerY - size / 2);
    ctx.lineTo(centerX + size / 2, centerY);
    ctx.lineTo(centerX, centerY + size / 2);
    ctx.lineTo(centerX - size / 2, centerY);
    ctx.closePath();
    ctx.stroke();
    
    // Draw internal facet lines
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.5)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(centerX, centerY - size / 2);
    ctx.lineTo(centerX, centerY);
    ctx.moveTo(centerX - size / 2, centerY);
    ctx.lineTo(centerX, centerY);
    ctx.moveTo(centerX + size / 2, centerY);
    ctx.lineTo(centerX, centerY);
    ctx.moveTo(centerX, centerY + size / 2);
    ctx.lineTo(centerX, centerY);
    ctx.stroke();
}

function drawGoal(ctx, goal, frameCount) {
    // Draw static pole
    ctx.fillStyle = '#666666';
    ctx.fillRect(goal.x + 10, goal.y, 8, goal.height);
    
    // Add pole highlights
    ctx.fillStyle = '#888888';
    ctx.fillRect(goal.x + 10, goal.y, 2, goal.height);
    
    // Calculate animation frame (8-frame cycle)
    const animFrame = Math.floor(frameCount / 8) % 8;
    
    // Flag dimensions
    const flagWidth = 50;
    const flagHeight = 30;
    const flagX = goal.x + 18;
    const flagY = goal.y + 20;
    
    // Draw waving flag with sine wave
    ctx.save();
    
    // Draw flag stripes (purple and white alternating)
    const stripeHeight = flagHeight / 4;
    const colors = ['#790ECB', '#ffffff', '#790ECB', '#ffffff'];
    
    for (let i = 0; i < 4; i++) {
        ctx.fillStyle = colors[i];
        ctx.beginPath();
        
        // Create wave effect using sine wave
        const segments = 10;
        for (let j = 0; j <= segments; j++) {
            const x = flagX + (j / segments) * flagWidth;
            const waveOffset = Math.sin((j / segments) * Math.PI * 2 + (animFrame / 8) * Math.PI * 2) * 3;
            const y = flagY + i * stripeHeight + waveOffset;
            
            if (j === 0) {
                ctx.moveTo(x, y);
            } else {
                ctx.lineTo(x, y);
            }
        }
        
        // Complete the stripe
        for (let j = segments; j >= 0; j--) {
            const x = flagX + (j / segments) * flagWidth;
            const waveOffset = Math.sin((j / segments) * Math.PI * 2 + (animFrame / 8) * Math.PI * 2) * 3;
            const y = flagY + (i + 1) * stripeHeight + waveOffset;
            ctx.lineTo(x, y);
        }
        
        ctx.closePath();
        ctx.fill();
    }
    
    // Draw flag outline
    ctx.strokeStyle = '#333333';
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let j = 0; j <= 10; j++) {
        const x = flagX + (j / 10) * flagWidth;
        const waveOffset = Math.sin((j / 10) * Math.PI * 2 + (animFrame / 8) * Math.PI * 2) * 3;
        const y = flagY + waveOffset;
        if (j === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
    }
    ctx.stroke();
    
    ctx.restore();
    
    // Draw "GOAL" text below flag
    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 16px Courier New';
    ctx.textAlign = 'center';
    ctx.fillText('GOAL', goal.x + goal.width / 2, goal.y + goal.height - 10);
}

// Helper function to lighten a color
function lightenColor(color, amount) {
    // Parse hex color
    const hex = color.replace('#', '');
    const r = parseInt(hex.substr(0, 2), 16);
    const g = parseInt(hex.substr(2, 2), 16);
    const b = parseInt(hex.substr(4, 2), 16);
    
    // Lighten by moving towards white
    const newR = Math.min(255, Math.floor(r + (255 - r) * amount));
    const newG = Math.min(255, Math.floor(g + (255 - g) * amount));
    const newB = Math.min(255, Math.floor(b + (255 - b) * amount));
    
    return `rgb(${newR}, ${newG}, ${newB})`;
}

// Helper function to darken a color
function darkenColor(color, amount) {
    // Parse hex color
    const hex = color.replace('#', '');
    const r = parseInt(hex.substr(0, 2), 16);
    const g = parseInt(hex.substr(2, 2), 16);
    const b = parseInt(hex.substr(4, 2), 16);
    
    // Darken by moving towards black
    const newR = Math.max(0, Math.floor(r * (1 - amount)));
    const newG = Math.max(0, Math.floor(g * (1 - amount)));
    const newB = Math.max(0, Math.floor(b * (1 - amount)));
    
    return `rgb(${newR}, ${newG}, ${newB})`;
}

function updateHUD() {
    document.getElementById('score').textContent = `Score: ${game.score}`;
    document.getElementById('high-score').textContent = `High Score: ${game.highScore}`;
    document.getElementById('lives').textContent = `Lives: ${game.lives}`;
    document.getElementById('level-name').textContent = game.levelData.name;
}

function showScreen(screenId) {
    document.querySelectorAll('.screen').forEach(screen => {
        screen.classList.remove('active');
    });
    document.getElementById(screenId).classList.add('active');
}

function gameOver() {
    if (game.gameLoop) cancelAnimationFrame(game.gameLoop);
    
    // Save current score and update high score if needed
    SaveSystem.saveCurrentScore(game.score);
    if (SaveSystem.updateHighScore(game.score)) {
        game.highScore = game.score;
    }
    
    document.getElementById('final-score').textContent = `Final Score: ${game.score}`;
    showScreen('game-over-screen');
    
    // Reset for next game
    game.score = 0;
    game.lives = CONFIG.player.startLives;
    game.nextLifeAt = 500;
}

function levelComplete() {
    if (game.gameLoop) cancelAnimationFrame(game.gameLoop);
    
    // Save current score and update high score if needed
    SaveSystem.saveCurrentScore(game.score);
    if (SaveSystem.updateHighScore(game.score)) {
        game.highScore = game.score;
    }
    
    document.getElementById('level-score').textContent = `Score: ${game.score}`;
    showScreen('level-complete-screen');
}

// Start the game
init();
