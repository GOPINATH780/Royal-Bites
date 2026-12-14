
require('dotenv').config();

const express = require('express');
const mongoose = require('mongoose');
const bcrypt = require('bcrypt');
const cors = require('cors');
const jwt = require('jsonwebtoken');
const Razorpay = require('razorpay');
const crypto = require('crypto');
const { Resend } = require('resend');

const resend = new Resend(process.env.RESEND_API_KEY);

const app = express();

// Middleware
app.use(cors());
app.use(express.json());
app.use(express.static('public'));

// Environment configuration
const PORT = process.env.PORT || 3000;
const JWT_SECRET = process.env.JWT_SECRET;

// Razorpay configuration
let razorpay = null;

if (process.env.RAZORPAY_KEY_ID && process.env.RAZORPAY_KEY_SECRET) {
    razorpay = new Razorpay({
        key_id: process.env.RAZORPAY_KEY_ID,
        key_secret: process.env.RAZORPAY_KEY_SECRET
    });
}

// ================================
// USER MODEL
// ================================

const userSchema = new mongoose.Schema({
    name: {
        type: String,
        required: true
    },
    email: {
        type: String,
        required: true,
        unique: true,
        lowercase: true,
        trim: true
    },
    phone: String,
    password: {
        type: String,
        required: true
    },
    address: String,

    resetPasswordToken: {
        type: String,
        default: null
    },

    resetPasswordExpires: {
        type: Date,
        default: null
    }
});

const User = mongoose.model('User', userSchema);

// ================================
// ORDER MODEL
// ================================

const orderSchema = new mongoose.Schema({
    orderId: {
        type: String,
        required: true,
        unique: true
    },

    userId: {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'User',
        required: true
    },

    items: [{
        name: String,
        price: Number,
        image: String,
        description: String,
        quantity: Number
    }],

    subtotal: {
        type: Number,
        required: true
    },

    deliveryFee: {
        type: Number,
        default: 40
    },

    total: {
        type: Number,
        required: true
    },

    razorpayOrderId: {
        type: String,
        required: true,
        unique: true
    },

    paymentId: {
        type: String,
        default: null
    },

    paymentMethod: {
        type: String,
        default: 'Razorpay'
    },

    paymentStatus: {
        type: String,
        default: 'Pending'
    },

    status: {
        type: String,
        default: 'Payment Pending'
    },

    date: {
        type: Date,
        default: Date.now
    }

}, { timestamps: true });

const Order = mongoose.model('Order', orderSchema);

// ================================
// CONTACT MODEL
// ================================

const contactSchema = new mongoose.Schema({

    name: {
        type: String,
        required: true,
        trim: true,
        maxlength: 100
    },

    mobile: {
        type: String,
        required: true,
        match: /^[0-9]{10}$/
    },

    message: {
        type: String,
        required: true,
        trim: true,
        maxlength: 2000
    },

    submittedAt: {
        type: Date,
        default: Date.now
    }

}, { timestamps: true });

const Contact = mongoose.model('Contact', contactSchema);

// ================================
// AUTHENTICATION MIDDLEWARE
// ================================

function authenticateToken(req, res, next) {

    const authHeader = req.headers.authorization;

    const token = authHeader && authHeader.split(' ')[1];

    if (!token) {
        return res.status(401).json({
            success: false,
            message: 'Authentication required. Please log in.'
        });
    }

    if (!JWT_SECRET) {
        return res.status(500).json({
            success: false,
            message: 'JWT configuration is missing.'
        });
    }

    try {

        const decoded = jwt.verify(token, JWT_SECRET);

        req.user = decoded;

        next();

    } catch (error) {

        return res.status(401).json({
            success: false,
            message: 'Invalid or expired login session.'
        });

    }
}

// ================================
// REGISTER
// ================================

app.post('/register', async (req, res) => {

    try {

        const { name, email, phone, password, address } = req.body;

        if (!name || !email || !phone || !password || !address) {
            return res.status(400).json({
                success: false,
                message: 'All fields are required.'
            });
        }

        const normalizedEmail = email.trim().toLowerCase();

        const existingUser = await User.findOne({
            email: normalizedEmail
        });

        if (existingUser) {
            return res.status(400).json({
                success: false,
                message: 'Email already registered.'
            });
        }

        const hashedPassword = await bcrypt.hash(password, 10);

        const user = new User({
            name,
            email: normalizedEmail,
            phone,
            address,
            password: hashedPassword
        });

        await user.save();

        res.status(201).json({
            success: true,
            message: 'Registration successful.'
        });

    } catch (error) {

        console.error('Registration error:', error);

        res.status(500).json({
            success: false,
            message: 'Registration failed.'
        });

    }

});

// ================================
// LOGIN
// ================================

app.post('/login', async (req, res) => {

    try {

        const { email, password } = req.body;

        if (!email || !password) {
            return res.status(400).json({
                success: false,
                message: 'Email and password are required.'
            });
        }

        const normalizedEmail = email.trim().toLowerCase();

        const user = await User.findOne({
            email: normalizedEmail
        });

        if (!user) {
            return res.status(401).json({
                success: false,
                message: 'Invalid email or password.'
            });
        }

        const isValid = await bcrypt.compare(
            password,
            user.password
        );

        if (!isValid) {
            return res.status(401).json({
                success: false,
                message: 'Invalid email or password.'
            });
        }

        if (!JWT_SECRET) {
            return res.status(500).json({
                success: false,
                message: 'JWT configuration is missing.'
            });
        }

        const token = jwt.sign(
            {
                userId: user._id.toString(),
                email: user.email
            },
            JWT_SECRET,
            { expiresIn: '7d' }
        );

        res.json({
            success: true,
            message: 'Login successful.',

            token,

            user: {
                name: user.name,
                email: user.email,
                phone: user.phone,
                address: user.address
            }
        });

    } catch (error) {

        console.error('Login error:', error);

        res.status(500).json({
            success: false,
            message: 'Login failed.'
        });

    }

});

// ================================
// GET LOGGED-IN USER DETAILS
// ================================

app.get('/api/user/:email', authenticateToken, async (req, res) => {

    try {

        const requestedEmail = req.params.email.toLowerCase();

        if (requestedEmail !== req.user.email) {
            return res.status(403).json({
                success: false,
                message: 'You cannot access another user account.'
            });
        }

        const user = await User.findById(req.user.userId)
            .select('-password');

        if (!user) {
            return res.status(404).json({
                success: false,
                message: 'User not found.'
            });
        }

        res.json(user);

    } catch (error) {

        console.error('Profile error:', error);

        res.status(500).json({
            success: false,
            message: 'Unable to fetch profile.'
        });

    }

});

// ================================
// CREATE RAZORPAY ORDER
// ================================

app.post('/api/payment/create-order', authenticateToken, async (req, res) => {

    try {

        if (!razorpay) {
            return res.status(503).json({
                success: false,
                message: 'Razorpay is not configured on the server.'
            });
        }

        const { items } = req.body;

        if (!Array.isArray(items) || items.length === 0) {
            return res.status(400).json({
                success: false,
                message: 'Your cart is empty.'
            });
        }

        let subtotal = 0;

        const cleanItems = [];

        for (const item of items) {

            const name = String(item.name || '').trim();
            const price = Number(item.price);
            const quantity = Number(item.quantity);

            if (
                !name ||
                !Number.isFinite(price) ||
                price <= 0 ||
                !Number.isInteger(quantity) ||
                quantity < 1 ||
                quantity > 10
            ) {
                return res.status(400).json({
                    success: false,
                    message: 'Invalid item details.'
                });
            }

            const itemTotal = price * quantity;

            subtotal += itemTotal;

            cleanItems.push({
                name,
                price,
                quantity,
                image: String(item.image || ''),
                description: String(item.description || '')
            });

        }

        subtotal = Number(subtotal.toFixed(2));

        const deliveryFee = 40;

        const total = Number((subtotal + deliveryFee).toFixed(2));

        const amountInPaise = Math.round(total * 100);

        const generatedOrderId =
            'RB-' + Date.now() + '-' +
            crypto.randomBytes(3).toString('hex').toUpperCase();

        // Create Razorpay order on backend
        const razorpayOrder = await razorpay.orders.create({

            amount: amountInPaise,

            currency: 'INR',

            receipt: generatedOrderId,

            notes: {
                customerId: req.user.userId,
                orderId: generatedOrderId
            }

        });

        // Save pending order in MongoDB
        const order = new Order({

            orderId: generatedOrderId,

            userId: req.user.userId,

            items: cleanItems,

            subtotal,

            deliveryFee,

            total,

            razorpayOrderId: razorpayOrder.id,

            paymentStatus: 'Pending',

            status: 'Payment Pending'

        });

        await order.save();

        res.status(201).json({

            success: true,

            message: 'Payment order created.',

            keyId: process.env.RAZORPAY_KEY_ID,

            razorpayOrderId: razorpayOrder.id,

            amount: razorpayOrder.amount,

            currency: razorpayOrder.currency,

            orderId: order.orderId

        });

    } catch (error) {

        console.error('Create payment order error:', error);

        res.status(500).json({
            success: false,
            message: 'Unable to create payment order.'
        });

    }

});

// ================================
// VERIFY RAZORPAY PAYMENT
// ================================

app.post('/api/payment/verify', authenticateToken, async (req, res) => {

    try {

        if (!process.env.RAZORPAY_KEY_SECRET || !razorpay) {
            return res.status(503).json({
                success: false,
                message: 'Razorpay is not configured.'
            });
        }

        const {
            razorpay_order_id,
            razorpay_payment_id,
            razorpay_signature
        } = req.body;

        if (
            !razorpay_order_id ||
            !razorpay_payment_id ||
            !razorpay_signature
        ) {
            return res.status(400).json({
                success: false,
                message: 'Payment verification details are missing.'
            });
        }

        const order = await Order.findOne({
            razorpayOrderId: razorpay_order_id,
            userId: req.user.userId
        });

        if (!order) {
            return res.status(404).json({
                success: false,
                message: 'Order not found.'
            });
        }

        // Avoid processing an already verified order again
        if (order.paymentStatus === 'Paid') {
            return res.json({
                success: true,
                message: 'Payment already verified.',
                orderId: order.orderId
            });
        }

        // Generate expected Razorpay signature
        const generatedSignature = crypto
            .createHmac('sha256', process.env.RAZORPAY_KEY_SECRET)
            .update(razorpay_order_id + '|' + razorpay_payment_id)
            .digest('hex');

        const receivedSignature = Buffer.from(
            razorpay_signature,
            'hex'
        );

        const expectedSignature = Buffer.from(
            generatedSignature,
            'hex'
        );

        if (
            receivedSignature.length !== expectedSignature.length ||
            !crypto.timingSafeEqual(receivedSignature, expectedSignature)
        ) {
            return res.status(400).json({
                success: false,
                message: 'Payment signature verification failed.'
            });
        }

        // Confirm payment details with Razorpay
        const payment = await razorpay.payments.fetch(
            razorpay_payment_id
        );

        if (
            payment.order_id !== razorpay_order_id ||
            Number(payment.amount) !== Math.round(order.total * 100) ||
            payment.currency !== 'INR' ||
            payment.status !== 'captured'
        ) {
            return res.status(400).json({
                success: false,
                message: 'Payment has not been successfully captured.'
            });
        }

        // Update MongoDB order after verification
        order.paymentId = razorpay_payment_id;

        order.paymentStatus = 'Paid';

        order.status = 'Processing';

        await order.save();

        res.json({

            success: true,

            message: 'Payment verified and order saved successfully.',

            orderId: order.orderId

        });

    } catch (error) {

        console.error('Payment verification error:', error);

        res.status(500).json({
            success: false,
            message: 'Payment verification failed.'
        });

    }

});

// ================================
// GET CUSTOMER ORDER HISTORY
// ================================

app.get('/api/orders', authenticateToken, async (req, res) => {

    try {

        const orders = await Order.find({
            userId: req.user.userId,
            paymentStatus: 'Paid'
        })
        .sort({ createdAt: -1 })
        .select('-__v');

        res.json({
            success: true,
            orders
        });

    } catch (error) {

        console.error('Order history error:', error);

        res.status(500).json({
            success: false,
            message: 'Unable to load order history.'
        });

    }

});

// ======================================
// FORGOT PASSWORD - SEND RESET EMAIL
// ======================================

app.post('/api/reset-password', async (req, res) => {

    try {

        const email = String(req.body.email || '').trim().toLowerCase();

        if (!email) {
            return res.status(400).json({
                success: false,
                message: 'Email address is required.'
            });
        }

        // Check Resend configuration
        if (!process.env.RESEND_API_KEY) {
            return res.status(503).json({
                success: false,
                message: 'Email service is not configured.'
            });
        }

        const user = await User.findOne({ email });

        // Do not reveal whether an account exists.
        if (!user) {
            return res.json({
                success: true,
                message: 'If the email is registered, a reset link will be sent.'
            });
        }

        // Generate a secure random token.
        const resetToken = crypto.randomBytes(32).toString('hex');

        // Store only the hashed token in MongoDB.
        const hashedToken = crypto
            .createHash('sha256')
            .update(resetToken)
            .digest('hex');

        user.resetPasswordToken = hashedToken;
        user.resetPasswordExpires = Date.now() + 15 * 60 * 1000;

        await user.save();

        const resetUrl =
            `${process.env.FRONTEND_URL}?token=${resetToken}`;

        // Send password reset email using Resend
        const { data, error } = await resend.emails.send({

            from: 'Royal Bites <onboarding@resend.dev>',

            to: [user.email],

            subject: 'Royal Bites - Password Reset',

            html: `
                <div style="font-family:Arial,sans-serif; padding:25px;">
                    <h2 style="color:#D4AF37;">Royal Bites</h2>

                    <h3>Password Reset Request</h3>

                    <p>Hello ${user.name},</p>

                    <p>
                        We received a request to reset your password.
                        Click the button below to create a new password.
                    </p>

                    <a href="${resetUrl}"
                       style="display:inline-block;
                       padding:12px 25px;
                       background:#D4AF37;
                       color:#080808;
                       text-decoration:none;
                       border-radius:6px;
                       font-weight:bold;">
                        Reset Password
                    </a>

                    <p>This link expires in 15 minutes.</p>

                    <p>If you did not request this, ignore this email.</p>
                </div>
            `

        });

        if (error) {

            console.error('Resend email error:', error);

            return res.status(500).json({
                success: false,
                message: 'Unable to send reset email. Please try again.'
            });

        }

        console.log('Reset email accepted by Resend:', data?.id);

        res.json({
            success: true,
            message: 'If the email is registered, a reset link will be sent.'
        });

    } catch (error) {

        console.error('Reset email error:', error);

        res.status(500).json({
            success: false,
            message: 'Unable to send reset email. Please try again.'
        });

    }

});

// ======================================
// UPDATE PASSWORD
// ======================================

app.post('/api/update-password', async (req, res) => {

    try {

        const { token, newPassword } = req.body;

        if (!token || !newPassword) {
            return res.status(400).json({
                success: false,
                message: 'Reset token and new password are required.'
            });
        }

        if (newPassword.length < 8) {
            return res.status(400).json({
                success: false,
                message: 'Password must contain at least 8 characters.'
            });
        }

        // Hash the token before searching MongoDB.
        const hashedToken = crypto
            .createHash('sha256')
            .update(token)
            .digest('hex');

        const user = await User.findOne({
            resetPasswordToken: hashedToken,
            resetPasswordExpires: { $gt: Date.now() }
        });

        if (!user) {
            return res.status(400).json({
                success: false,
                message: 'Reset link is invalid or expired. Please request a new one.'
            });
        }

        // Hash the new password just like registration.
        user.password = await bcrypt.hash(newPassword, 10);

        // Invalidate the reset link after successful use.
        user.resetPasswordToken = null;
        user.resetPasswordExpires = null;

        await user.save();

        res.json({
            success: true,
            message: 'Password updated successfully. Please log in.'
        });

    } catch (error) {

        console.error('Update password error:', error);

        res.status(500).json({
            success: false,
            message: 'Unable to update password.'
        });

    }

});

// ================================
// SAVE CONTACT FORM SUBMISSION
// ================================

app.post('/api/contact', async (req, res) => {

    try {

        const { name, mobile, message } = req.body;

        if (!name || !mobile || !message) {
            return res.status(400).json({
                success: false,
                message: 'Please fill in all contact fields.'
            });
        }

        const cleanName = String(name).trim();
        const cleanMobile = String(mobile).trim();
        const cleanMessage = String(message).trim();

        if (!/^[0-9]{10}$/.test(cleanMobile)) {
            return res.status(400).json({
                success: false,
                message: 'Please enter a valid 10-digit mobile number.'
            });
        }

        if (
            !cleanName ||
            cleanName.length > 100 ||
            !cleanMessage ||
            cleanMessage.length > 2000
        ) {
            return res.status(400).json({
                success: false,
                message: 'Please enter valid contact details.'
            });
        }

        const contact = new Contact({
            name: cleanName,
            mobile: cleanMobile,
            message: cleanMessage
        });

        await contact.save();

        res.status(201).json({
            success: true,
            message: 'Your message has been submitted successfully!'
        });

    } catch (error) {

        console.error('Contact form error:', error);

        res.status(500).json({
            success: false,
            message: 'Unable to submit your message. Please try again.'
        });

    }

});

// ================================
// LOGOUT / SERVER
// ================================

app.get('/', (req, res) => {
    res.send('Royal Bites API is running.');
});

// ================================
// MONGODB CONNECTION
// ================================

mongoose.connect(
    process.env.MONGODB_URI || 'mongodb://127.0.0.1:27017/foodieserves'
)
.then(() => {

    console.log('MongoDB Connected Successfully');

    app.listen(PORT, () => {
        console.log(`Server running on http://localhost:${PORT}`);
    });

})
.catch(error => {

    console.error('MongoDB Connection Error:', error);

});
